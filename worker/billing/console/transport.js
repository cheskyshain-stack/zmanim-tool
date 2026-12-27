export const demo=null;
// Only the loopback sample server serves this file. The website build
// explicitly supplies its authenticated transport instead.
export const isSite = false;
export const canManage = () => true;
export const request = (path, options) => fetch('./api/' + path, options);
