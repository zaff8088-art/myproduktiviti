import { Buffer } from 'buffer';
// Polifil 'buffer' tidak menyokong pengekodan base64url — tambah sokongan.
const proto = Buffer.prototype as any;
if (!proto.__b64url) {
  const orig = proto.toString;
  proto.toString = function (enc?: string, ...rest: any[]) {
    if (enc === 'base64url') return orig.call(this, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return orig.call(this, enc, ...rest);
  };
  const from = Buffer.from.bind(Buffer) as any;
  (Buffer as any).from = (v: any, enc?: any, ...r: any[]) => enc === 'base64url' && typeof v === 'string' ? from(v.replace(/-/g, '+').replace(/_/g, '/'), 'base64') : from(v, enc, ...r);
  proto.__b64url = true;
}
export { Buffer };
