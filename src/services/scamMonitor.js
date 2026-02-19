const BLACKLIST = ['OHO', 'POGO', 'Easy-Cash-PH'];
exports.verifyEntity = (name) => {
    const isScam = BLACKLIST.some(scam => name.toUpperCase().includes(scam.toUpperCase()));
    return { safe: !isScam, risk: isScam ? 'CRITICAL' : 'LOW' };
};
