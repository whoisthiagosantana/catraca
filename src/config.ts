function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  return value;
}

export const config = {
  appEnv: process.env.APP_ENV ?? 'production',
  databaseUrl: required('DATABASE_URL'),
  partnerApiKey: required('PARTNER_API_KEY'),
  // Portas dentro do container; as do host são definidas no compose.yaml.
  webPort: 3000,
  apiPort: 3001,
};
