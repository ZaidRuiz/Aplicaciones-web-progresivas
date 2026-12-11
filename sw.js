// sw.js - Service Worker con Precaché, Intercepción y Background Sync
importScripts('https://cdn.jsdelivr.net/npm/idb@7/build/umd.js');

const CACHE_NAME = 'devconnect-shell-v7';
const DB_NAME = 'DevConnectDB';
const DB_VERSION = 2;
const STORE_NAME = 'posts';
const QUEUE_STORE = 'syncQueue';
const SYNC_TAG = 'sync-posts';

const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/css/style.css',
    '/js/db.js',
    '/js/app.js',
    '/manifest.json',
    '/images/im192.png',
    '/images/im512.png',
    'https://cdn.jsdelivr.net/npm/idb@7/build/umd.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'
];

self.addEventListener('install', event => {
    console.log('SW: Instalando y precacheando recursos...');

    event.waitUntil(
        caches.open(CACHE_NAME)
        .then(async cache => {
            console.log('SW: Caché abierta:', CACHE_NAME);

            for (let asset of STATIC_ASSETS) {
                try {
                    await cache.add(asset);
                    console.log('✅ Archivo guardado con éxito:', asset);
                } catch (err) {
                    console.error('❌ Error al guardar el archivo:', asset, err);
                }
            }
        })
        .then(() => {
            console.log('SW: Proceso de instalación finalizado.');
            return self.skipWaiting();
        })
    );
});

self.addEventListener('activate', event => {
    console.log('SW: Activado y listo.');
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cache => {
                    if (cache !== CACHE_NAME) {
                        console.log('SW: Borrando caché obsoleta:', cache);
                        return caches.delete(cache);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    event.respondWith(
        caches.match(event.request)
        .then(responseInCache => {
            if (responseInCache) {
                console.log('SW: Sirviendo desde Caché ->', event.request.url);
                return responseInCache;
            }

            console.log('SW: No está en caché. Buscando en Red ->', event.request.url);
            return fetch(event.request);
        })
        .catch(error => {
            console.error('SW: Error en fetch y recurso no disponible:', error);
        })
    );
});

async function abrirDBDesdeSW() {
    return idb.openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                const store = db.createObjectStore(STORE_NAME, {
                    keyPath: 'id',
                    autoIncrement: true
                });
                store.createIndex('autor', 'autor', { unique: false });
            }
            if (!db.objectStoreNames.contains(QUEUE_STORE)) {
                const queueStore = db.createObjectStore(QUEUE_STORE, {
                    keyPath: 'id',
                    autoIncrement: true
                });
                queueStore.createIndex('estado', 'estado', { unique: false });
            }
        }
    });
}

async function procesarColaSincronizacion() {
    console.log('SW: Ejecutando sincronización en segundo plano para cola de posts...');
    const db = await abrirDBDesdeSW();
    const operaciones = await db.getAll(QUEUE_STORE);
    const pendientes = operaciones
        .filter(op => op.estado === 'pendiente')
        .sort((a, b) => a.id - b.id);

    let procesadas = 0;

    for (const op of pendientes) {
        try {
            if (op.tipo === 'CREAR_POST' && op.payload ? .id) {
                const postActual = await db.get(STORE_NAME, Number(op.payload.id));
                if (postActual) {
                    await db.put(STORE_NAME, {
                        ...postActual,
                        sincronizado: true,
                        sincronizadoEn: new Date().toISOString()
                    });
                }
            }

            await db.delete(QUEUE_STORE, op.id);
            procesadas++;
            console.log(`SW: Operación #${op.id} (${op.tipo}) sincronizada y retirada de la cola.`);
        } catch (err) {
            console.error(`SW: Error al sincronizar operación #${op.id}:`, err);
        }
    }

    const clientes = await self.clients.matchAll({ includeUncontrolled: true });
    for (const cliente of clientes) {
        cliente.postMessage({
            type: 'SYNC_COMPLETED',
            procesadas
        });
    }

    console.log(`SW: Sincronización finalizada. Operaciones procesadas: ${procesadas}`);
}

self.addEventListener('sync', event => {
    if (event.tag === SYNC_TAG) {
        console.log('SW: Evento sync recibido con tag:', event.tag);
        event.waitUntil(procesarColaSincronizacion());
    }
});