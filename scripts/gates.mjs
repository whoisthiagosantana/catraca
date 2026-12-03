// Gates: checagem de tipos e testes em containers, com banco descartável.
// Roda no Node do host sem nenhuma dependência instalada.
// Uma execução por vez na máquina (inclusive entre worktrees): as demais esperam o lock.
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const project = process.env.GATES_PROJECT || 'catraca-gates';
const base = ['compose', '-p', project, '-f', 'compose.gates.yaml'];
// Nome fixo, sem depender do projeto: também impede duas builds de imagem ao mesmo tempo.
const lock = join(tmpdir(), 'catraca-gates.lock');
const owner = String(process.pid);

let current = null;
let interrupted = false;

// A interrupção encerra o passo em curso, mas não impede a derrubada no fim.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    interrupted = true;
    current?.kill(signal);
  });
}

function compose(args) {
  return new Promise((resolve) => {
    current = spawn('docker', [...base, ...args], { cwd: root, stdio: 'inherit' });
    current.on('error', (error) => {
      console.error(error.message);
      resolve(1);
    });
    current.on('close', (code) => resolve(code ?? 1));
  });
}

function ignoring(codes, action) {
  try {
    return action();
  } catch (error) {
    if (!codes.includes(error.code)) throw error;
  }
}

// O lock é um diretório com um arquivo cujo nome é o PID do dono. Ele já nasce preenchido por
// `rename`, que é atômico e falha se houver um lock com dono.
function tryLock() {
  const staging = mkdtempSync(`${lock}-`);
  try {
    chmodSync(staging, 0o755);
    writeFileSync(join(staging, owner), '');
    renameSync(staging, lock);
    return true;
  } catch (error) {
    if (!['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(error.code)) throw error;
    return false;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

// Remove só o arquivo daquele dono, e o diretório apenas se ficar vazio: nunca o lock de outro.
function dropLock(pid) {
  if (pid) ignoring(['ENOENT'], () => unlinkSync(join(lock, pid)));
  ignoring(['ENOENT', 'ENOTEMPTY', 'EEXIST'], () => rmdirSync(lock));
}

function isAlive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/** Espera a vez. Devolve `false` se for interrompido antes de obter o lock. */
async function acquireLock() {
  let announced;
  while (!interrupted) {
    if (tryLock()) return true;
    const holder = ignoring(['ENOENT'], () => readdirSync(lock))?.[0];
    if (!holder || !isAlive(holder)) {
      if (holder) console.error(`Removendo lock órfão dos gates (o PID ${holder} não existe mais).`);
      dropLock(holder);
    } else if (holder !== announced) {
      console.error(`Aguardando outra execução dos gates terminar (PID ${holder}, lock em ${lock})...`);
      announced = holder;
    }
    await sleep(500);
  }
  return false;
}

async function gates() {
  const build = await compose(['build']);
  if (build !== 0 || interrupted) return build || 130;
  const tests = await compose(['run', '--rm', 'tests']);
  return interrupted ? tests || 130 : tests;
}

async function lockedGates() {
  // Sem o lock não há o que derrubar: o projeto pode estar em uso por quem o detém.
  if (!(await acquireLock())) return 130;
  let code = 1;
  try {
    try {
      code = interrupted ? 130 : await gates();
    } finally {
      const down = await compose(['down', '-v', '--remove-orphans']);
      if (code === 0) code = down;
    }
  } finally {
    dropLock(owner);
  }
  return code;
}

process.exitCode = await lockedGates();
