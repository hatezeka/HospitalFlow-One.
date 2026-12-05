import { Server } from 'node:net';

const listen = Server.prototype.listen;

Server.prototype.listen = function (port, ...args) {
  if (typeof port === 'number') {
    const host = typeof args[0] === 'string' ? args.shift() : undefined;
    if (host && host !== '127.0.0.1') throw new Error('QA requires a loopback-only listener.');
    if (args[0] === undefined && args.length > 1) args.shift();
    return listen.call(this,port,'127.0.0.1',...args);
  }
  if (port && typeof port === 'object' && typeof port.port === 'number' && !port.path) {
    if (port.host && port.host !== '127.0.0.1') throw new Error('QA requires a loopback-only listener.');
    return listen.call(this,{...port,host:'127.0.0.1'},...args);
  }
  throw new Error('QA requires an explicit TCP listener.');
};
