export function promisify(fn: any) { return (...args: any[]) => new Promise((res, rej) => fn(...args, (e: any, v: any) => (e ? rej(e) : res(v)))); }
export default { promisify };
