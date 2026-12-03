// Gates: checagem de tipos e testes em containers, com banco descartável.
// Roda no Node do host sem nenhuma dependência instalada.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const project = process.env.GATES_PROJECT || 'catraca-gates';
const base = ['compose', '-p', project, '-f', 'compose.gates.yaml'];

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

async function gates() {
  const build = await compose(['build']);
  if (build !== 0 || interrupted) return build || 130;
  const tests = await compose(['run', '--rm', 'tests']);
  return interrupted ? tests || 130 : tests;
}

let code = 1;
try {
  code = await gates();
} finally {
  const down = await compose(['down', '-v', '--remove-orphans']);
  if (code === 0) code = down;
}
process.exitCode = code;
