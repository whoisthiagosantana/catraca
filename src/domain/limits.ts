// Limites de entrada: o que passa deles é erro de validação, nunca erro do banco.

/** Nomes e locais. */
export const MAX_TEXT = 200;
/** Tamanho máximo de um endereço de e-mail (RFC 5321). */
export const MAX_EMAIL = 254;
export const MAX_PASSWORD = 200;
/** Maior valor de uma coluna `int` do PostgreSQL (lotação e preço em centavos). */
export const MAX_INT = 2_147_483_647;
