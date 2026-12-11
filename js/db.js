// js/db.js - Capa de persistencia con IndexedDB (librería idb v7)

const DB_NAME = 'DevConnectDB';
const DB_VERSION = 1;
const STORE_NAME = 'posts';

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
    // Mostrar los más recientes primero
    return items.sort((a, b) => b.id - a.id);
}

async function agregarPost({ autor, contenido }) {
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
        avatar
    };

    const id = await db.add(STORE_NAME, nuevoRegistro);
    return {...nuevoRegistro, id };
}

async function eliminarPost(id) {
    const db = await initDB();
    await db.delete(STORE_NAME, Number(id));
}