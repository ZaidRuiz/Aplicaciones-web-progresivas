// js/db.js - Persistencia local en IndexedDB y cola de sincronización
const DB_NAME = 'DevConnectDB';
const DB_VERSION = 2;
const STORE_NAME = 'posts';
const QUEUE_STORE = 'syncQueue';

async function initDB() {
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

async function obtenerPosts() {
    const db = await initDB();
    const items = await db.getAll(STORE_NAME);
    return items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0) || b.id - a.id);
}

async function agregarPostLocal({ autor, contenido, firestoreId = null, sincronizado = false, timestamp = Date.now(), tiempo = null }, opciones = { encolarSync: false }) {
    const db = await initDB();
    const autorLimpio = autor.trim();
    const contenidoLimpio = contenido.trim();
    const avatar = autorLimpio.charAt(0).toUpperCase() || 'U';
    const hora = tiempo || `Hoy · ${new Date(timestamp).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`;

    if (firestoreId) {
        const existentes = await db.getAll(STORE_NAME);
        const previo = existentes.find(p => p.firestoreId === firestoreId);
        if (previo) {
            const actualizado = {
                ...previo,
                autor: autorLimpio,
                contenido: contenidoLimpio,
                avatar,
                tiempo: hora,
                timestamp,
                sincronizado: true
            };
            await db.put(STORE_NAME, actualizado);
            return actualizado;
        }
    }

    const nuevoRegistro = {
        autor: autorLimpio,
        contenido: contenidoLimpio,
        avatar,
        tiempo: hora,
        timestamp,
        firestoreId,
        sincronizado
    };

    const id = await db.add(STORE_NAME, nuevoRegistro);
    const postGuardado = { ...nuevoRegistro, id };

    if (opciones.encolarSync) {
        await encolarOperacion({
            tipo: 'CREAR_POST',
            payload: postGuardado
        });
    }

    return postGuardado;
}

async function vincularFirestoreIdLocal(localId, firestoreId) {
    const db = await initDB();
    const actual = await db.get(STORE_NAME, Number(localId));
    if (!actual) return;
    await db.put(STORE_NAME, {
        ...actual,
        firestoreId,
        sincronizado: true
    });
}

async function eliminarPostLocal(id, opciones = { encolarSync: false }) {
    const db = await initDB();
    const postId = Number(id);
    const post = await db.get(STORE_NAME, postId);
    await db.delete(STORE_NAME, postId);

    if (opciones.encolarSync && post) {
        await encolarOperacion({
            tipo: 'ELIMINAR_POST',
            payload: {
                id: postId,
                firestoreId: post.firestoreId || null
            }
        });
    }

    return post?.firestoreId || null;
}

async function sincronizarPostsDesdeFirestore(docsFirestore) {
    const db = await initDB();
    const locales = await db.getAll(STORE_NAME);
    const pendientes = await db.getAll(QUEUE_STORE);
    const idsEliminadosPendientes = new Set(
        pendientes
            .filter(op => op.estado === 'pendiente' && op.tipo === 'ELIMINAR_POST' && op.payload?.firestoreId)
            .map(op => op.payload.firestoreId)
    );

    const remotosIds = new Set();

    for (const doc of docsFirestore) {
        if (idsEliminadosPendientes.has(doc.id)) continue;
        remotosIds.add(doc.id);

        const data = doc.data();
        const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : (data.timestamp || Date.now());
        const hora = data.tiempo || `Hoy · ${new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`;
        const existente = locales.find(p => p.firestoreId === doc.id);

        if (existente) {
            await db.put(STORE_NAME, {
                ...existente,
                autor: data.autor || existente.autor,
                contenido: data.contenido || existente.contenido,
                avatar: (data.autor || 'U').charAt(0).toUpperCase(),
                tiempo: hora,
                timestamp: ts,
                firestoreId: doc.id,
                sincronizado: true
            });
        } else {
            await db.add(STORE_NAME, {
                autor: data.autor || 'Anónimo',
                contenido: data.contenido || '',
                avatar: (data.autor || 'A').charAt(0).toUpperCase(),
                tiempo: hora,
                timestamp: ts,
                firestoreId: doc.id,
                sincronizado: true
            });
        }
    }

    const actualizadosLocales = await db.getAll(STORE_NAME);
    for (const item of actualizadosLocales) {
        if (item.firestoreId && !remotosIds.has(item.firestoreId)) {
            await db.delete(STORE_NAME, item.id);
        }
    }
}

async function encolarOperacion({ tipo, payload }) {
    const db = await initDB();
    return db.add(QUEUE_STORE, {
        tipo,
        payload,
        estado: 'pendiente',
        creadoEn: new Date().toISOString()
    });
}

async function obtenerColaPendiente() {
    const db = await initDB();
    const items = await db.getAll(QUEUE_STORE);
    return items
        .filter(item => item.estado === 'pendiente')
        .sort((a, b) => a.id - b.id);
}

async function contarPendientesSync() {
    const pendientes = await obtenerColaPendiente();
    return pendientes.length;
}