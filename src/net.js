'use strict';
// A legjobb LAN IPv4 cím kiválasztása (Wi-Fi/Ethernet előnyben, virtuális adapterek hátrébb).
const os = require('os');

const VIRTUAL = /(docker|veth|br-|vbox|virtualbox|vmnet|vmware|hyper-v|vethernet|wsl|utun|tun|tap|tailscale|zerotier|zt|ham|lo|loopback|bridge|awdl|llw|anpi|ipsec|ppp)/i;
const PREFERRED = /^(en\d|eth\d|wlan\d|wl|wi-?fi|wlp|enp|eno|ens|ethernet|vezeték)/i;

function scoreAddress(name, address) {
  let s = 0;
  if (/^192\.168\./.test(address)) s += 30;
  else if (/^10\./.test(address)) s += 20;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) s += 10;
  else if (/^169\.254\./.test(address)) s -= 50; // link-local
  else s += 5;
  if (PREFERRED.test(name)) s += 15;
  if (/wi-?fi|wlan|wl/i.test(name)) s += 5;
  if (VIRTUAL.test(name)) s -= 40;
  if (/^172\.17\./.test(address)) s -= 20; // docker alapértelmezett
  return s;
}

function listCandidates(ifaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, addrs] of Object.entries(ifaces || {})) {
    for (const a of addrs || []) {
      const fam = typeof a.family === 'number' ? (a.family === 4 ? 'IPv4' : 'IPv6') : a.family;
      if (fam !== 'IPv4' || a.internal) continue;
      out.push({ name, address: a.address, score: scoreAddress(name, a.address) });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

function pickLanIp(env = process.env, ifaces) {
  if (env.HOST_IP && env.HOST_IP.trim()) return env.HOST_IP.trim();
  const c = listCandidates(ifaces);
  return c.length ? c[0].address : '127.0.0.1';
}

module.exports = { pickLanIp, listCandidates, scoreAddress };
