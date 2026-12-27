/** The one of ZIP, with its bits in reverse */
const POLYNOMIAL = 0xedb88320;

/** The first one takes a byte. The others, a byte with zeros behind: eight at once is several times faster */
const TABLES = (() => {
    const tables = Array.from({ length: 8 }, () => new Uint32Array(256));

    for (let byte = 0; byte < 256; byte++) {
        let crc = byte;

        for (let bit = 0; bit < 8; bit++) {
            crc = crc & 1 ? (crc >>> 1) ^ POLYNOMIAL : crc >>> 1;
        }

        tables[0][byte] = crc;
    }

    for (let table = 1; table < 8; table++) {
        for (let byte = 0; byte < 256; byte++) {
            const before = tables[table - 1][byte];

            tables[table][byte] = (before >>> 8) ^ tables[0][before & 255];
        }
    }

    return tables;
})();

/** What a ZIP has to know that a file is whole */
export function crc32(data: Uint8Array) {
    const [t0, t1, t2, t3, t4, t5, t6, t7] = TABLES;
    const whole = data.length - (data.length % 8);
    let crc = 0xffffffff;
    let index = 0;

    for (; index < whole; index += 8) {
        crc ^= data[index] | (data[index + 1] << 8) | (data[index + 2] << 16) | (data[index + 3] << 24);
        crc =
            t7[crc & 255] ^
            t6[(crc >>> 8) & 255] ^
            t5[(crc >>> 16) & 255] ^
            t4[crc >>> 24] ^
            t3[data[index + 4]] ^
            t2[data[index + 5]] ^
            t1[data[index + 6]] ^
            t0[data[index + 7]];
    }

    for (; index < data.length; index++) {
        crc = (crc >>> 8) ^ t0[(crc ^ data[index]) & 255];
    }

    return ~crc >>> 0;
}

/** Of polynomials, which is what a CRC is made of */
function multiply(a: number, b: number) {
    let product = 0;

    for (let bit = 0x80000000; bit; bit >>>= 1) {
        if (a & bit) {
            product ^= b;
        }

        b = b & 1 ? (b >>> 1) ^ POLYNOMIAL : b >>> 1;
    }

    return product >>> 0;
}

/**
 * The CRC of two pieces together, from the one of each. The parts of a file arrive in any order, and reading them again
 * at the end would take as long as downloading them
 */
export function joinCrc32(first: number, second: number, secondLength: number) {
    // What the first one becomes with that many zeros behind
    let zeros = 0x80000000;
    // One byte, and twice as many in each turn
    let step = 0x00800000;

    for (let left = secondLength; left; left = Math.floor(left / 2)) {
        if (left % 2) {
            zeros = multiply(step, zeros);
        }

        step = multiply(step, step);
    }

    return (multiply(zeros, first) ^ second) >>> 0;
}
