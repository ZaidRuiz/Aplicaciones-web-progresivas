// js/db.js - Capa de persistencia con IndexedDB y cola de sincronización (librería idb v7)

const DB_NAME = 'DevConnectDB';
const DB_VERSION = 2;
const STORE_NAME = 'posts';
const QUEUE_STORE = 'syncQueue';

const postsSemilla = [{
        autor: 'Ana Martínez',
        tiempo: 'Hace 5 minutos',
        contenido: '¡Logré configurar mi Service Worker con estrategia Cache First! 🚀',
        avatar: 'A'
    },
    {
        autor: 'Carlos López',
        tiempo: 'Hace 15 minutos',
        contenido: 'Probando el renderizado dinámico en el cliente para el App Shell de DevConnect.',
        avatar: 'C'
    }
];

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

async function seedInitialPostsIfEmpty() {
    const db = await initDB();
    const count = await db.count(STORE_NAME);
    if (count === 0) {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        for (const post of postsSemilla) {
            await tx.store.add(post);
        }
        await tx.done;
    }
}

async function obtenerPosts() {
    const db = await initDB();
    const items = await db.getAll(STORE_NAME);
    return items.sort((a, b) => b.id - a.id);
}

async function agregarPost({ autor, contenido }, opciones = { encolarSync: true }) {
    const db = await initDB();
    const autorLimpio = autor.trim();
    const contenidoLimpio = contenido.trim();
    const avatar = autorLimpio.charAt(0).toUpperCase() || 'U';
    const hora = new Date().toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit'
    });

    const nuevoRegistro = {
        autor: autorLimpio,
        tiempo: `Hoy · ${hora}`,
        contenido: contenidoLimpio,
        avatar,
        sincronizado: navigator.onLine
    };

    const id = await db.add(STORE_NAME, nuevoRegistro);
    const postGuardado = {...nuevoRegistro, id };

    if (opciones.encolarSync) {
        await encolarOperacion({
            tipo: 'CREAR_POST',
            payload: postGuardado
        });
    }

    return postGuardado;
}

async function eliminarPost(id, opciones = { encolarSync: true }) {
    const db = await initDB();
    const postId = Number(id);
    await db.delete(STORE_NAME, postId);

    if (opciones.encolarSync) {
        await encolarOperacion({
            tipo: 'ELIMINAR_POST',
            payload: { id: postId }
        });
    }
}

async function encolarOperacion({ tipo, payload }) {
    const db = await initDB();
    const operacion = {
        tipo,
        payload,
        estado: 'pendiente',
        creadoEn: new Date().toISOString(),
        sinConexionAlCrear: !navigator.onLine
    };
    return db.add(QUEUE_STORE, operacion);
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