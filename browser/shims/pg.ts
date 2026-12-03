// pg tidak digunakan dalam pelayar (PGlite sahaja).
class Pool { constructor() { throw new Error('PostgreSQL rangkaian tidak tersedia dalam pelayar'); } }
export default { types: { setTypeParser() {} }, Pool };
