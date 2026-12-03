// Pengganti hono/cookie dalam pelayar: pengepala 'Cookie'/'Set-Cookie' dilarang dalam Request/Response pelayar,
// jadi kuki dibawa melalui X-Cookie / X-Set-Cookie antara cangkerang dan aplikasi (dalam halaman yang sama).
export function getCookie(c: any, name?: string): any {
  const raw: string = c.req.header('x-cookie') ?? '';
  const jar: Record<string, string> = {};
  for (const part of raw.split(';')) { const i = part.indexOf('='); if (i > 0) jar[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return name ? jar[name] : jar;
}
export function setCookie(c: any, name: string, value: string, opts: { maxAge?: number } = {}) {
  c.header('X-Set-Cookie', `${name}=${value}${opts.maxAge !== undefined ? `;max-age=${opts.maxAge}` : ''}`, { append: true });
}
export function deleteCookie(c: any, name: string) { c.header('X-Set-Cookie', `${name}=;max-age=0`, { append: true }); }
