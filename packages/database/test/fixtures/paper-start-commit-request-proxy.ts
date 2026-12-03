import { createConnection, createServer, type Socket } from 'node:net';

/** Test-only loopback relay. It drops a START transaction's outbound COMMIT. */
export async function paperStartCommitRequestProxy(connectionString: string) {
  const target = new URL(connectionString);
  if (target.hostname !== '127.0.0.1' || !/^\d+$/u.test(target.port))
    throw new Error('ISOLATED_PROXY_TARGET');
  const marker = Buffer.from('SELECT ctp_paper.evaluate_and_reserve(');
  const sockets = new Set<Socket>();
  let armed = false;
  let dropped = 0;
  const server = createServer((front) => {
    const back = createConnection({ host: target.hostname, port: Number(target.port) });
    sockets.add(front);
    sockets.add(back);
    const destroy = () => {
      front.destroy();
      back.destroy();
    };
    for (const socket of [front, back]) {
      socket.on('error', destroy);
      socket.once('close', () => {
        sockets.delete(socket);
        destroy();
      });
    }
    back.pipe(front);
    let input = Buffer.alloc(0);
    let startup = true;
    let selected = false;
    front.on('data', (bytes) => {
      input = Buffer.concat([input, bytes]);
      if (input.length > 2097152) return destroy();
      while (input.length >= (startup ? 4 : 5)) {
        const length = input.readInt32BE(startup ? 0 : 1);
        const total = length + (startup ? 0 : 1);
        if (length < 4 || total > 1048581) return destroy();
        if (input.length < total) return;
        const frame = input.subarray(0, total);
        input = input.subarray(total);
        if (!startup && (frame[0] === 80 || frame[0] === 81) && frame.includes(marker))
          selected = true;
        if (
          armed &&
          selected &&
          dropped === 0 &&
          !startup &&
          frame[0] === 81 &&
          frame.subarray(5).toString() === 'COMMIT\0'
        ) {
          dropped++;
          // PostgreSQL closes the open transaction without receiving COMMIT.
          return destroy();
        }
        startup = false;
        back.write(frame);
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('PROXY_PORT');
  const endpoint = new URL(target);
  endpoint.port = String(address.port);
  return {
    connectionString: endpoint.href,
    arm: () => {
      armed = true;
    },
    dropped: () => dropped,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
