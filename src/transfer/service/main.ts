import 'reflect-metadata';

import { writeFileSync } from 'node:fs';

import { BlockIoClient } from '../../block-io/block-io-client.class';
import { LoggerService } from '../../server/crosscutting/common/services/logger.service';

import { natOf } from '../protocol/nat-of.function';

import { ApiLink } from './api-link.class';
import { Peers } from './peers.class';

/**
 * Transfer service: moves parts between Block IO and the browsers, through direct connections. It runs in the network
 * of the node, because the one of the pods does not let anybody call it. That is why it is apart, does so little, and
 * listens to no request: it calls the API
 */
const {
    API_URL = 'http://localhost:4301',
    BLOCK_IO_URL = 'http://localhost:8080',
    BLOCK_IO_TOKEN,
    TRANSFER_SECRET = '',
    APP_VERSION,
    LOG_FORMAT = 'json',
    LOG_LEVEL = 'info',
    /** Written every time the API is there. Kubernetes looks at how old it is */
    ALIVE_FILE,
} = process.env;

const logger = new LoggerService({ appVersion: APP_VERSION, logFormat: LOG_FORMAT, logLevel: LOG_LEVEL });
const link = new ApiLink(API_URL, TRANSFER_SECRET);
const peers = new Peers({
    secret: TRANSFER_SECRET,
    blockIo: new BlockIoClient(BLOCK_IO_URL, BLOCK_IO_TOKEN),
    store: (upload, part) => link.store(upload, part),
    onError: (error) => logger.warn('Transfer failed', { error }),
    onDoors: (result) => logger.info(result.opened ? 'Door found' : 'No door found', { ...result }),
});
let connected = false;

const alive = () => connected && ALIVE_FILE && writeFileSync(ALIVE_FILE, '');

setInterval(alive, 10_000);
['SIGTERM', 'SIGINT'].forEach((signal) =>
    process.once(signal, () => {
        link.stop();
        peers.close();
        process.exit(0);
    }),
);

logger.info('Transfer service started', { api: API_URL });
void link.listen({
    onOffer: async (offer) => {
        const sdp = await peers.accept(offer);

        // Never the addresses: they say where people are
        logger.info(sdp ? 'Connection accepted' : 'Connection refused', {
            user: offer.user,
            connections: peers.size,
            nat: natOf(offer.sdp).nat,
        });

        return sdp;
    },
    onConnected: () => {
        connected = true;
        alive();
        logger.info('Connected with the API');
    },
    onLost: (error) => {
        connected = false;
        logger.warn('Connection with the API lost', { error });
    },
});
