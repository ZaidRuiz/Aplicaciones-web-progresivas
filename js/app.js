// js/app.js - App Shell, IndexedDB, Cloud Firestore (onSnapshot) y Background Sync
console.log('App Shell de DevConnect inicializado correctamente.');

const SYNC_TAG = 'sync-posts';
let unsubscribeFirestore = null;

function escaparHTML(texto = '') {
    return texto
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function renderizarFeed(posts) {
    const contenedorFeed = document.getElementById('feed');
    if (!contenedorFeed) return;

    if (!posts.length) {
        contenedorFeed.innerHTML = `
            <div class="bg-white p-6 rounded-lg shadow text-center text-gray-500 text-sm">
                No hay publicaciones guardadas. Pulsa el botón azul para agregar una.
            </div>
        `;
        return;
    }

    contenedorFeed.innerHTML = posts
        .map(post => `
            <article class="bg-white p-4 rounded-lg shadow mb-4" data-id="${post.id}">
                <div class="flex items-center justify-between mb-3">
                    <div class="flex items-center">
                        <div class="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold mr-3">
                            ${escaparHTML(post.avatar)}
                        </div>
                        <div>
                            <h2 class="font-bold text-gray-800">${escaparHTML(post.autor)}</h2>
                            <p class="text-xs text-gray-500">
                                ${escaparHTML(post.tiempo)} · ${post.sincronizado ? 'Firestore' : 'Pendiente sync'}
                            </p>
                        </div>
                    </div>
                    <button type="button" data-eliminar-id="${post.id}"
                        class="text-xs text-red-600 hover:bg-red-50 px-2 py-1 rounded transition"
                        title="Eliminar publicación">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
                <p class="text-gray-700">${escaparHTML(post.contenido)}</p>
            </article>
        `)
        .join('');
}

async function cargarYRenderizarPosts() {
    try {
        const posts = await obtenerPosts();
        renderizarFeed(posts);
    } catch (error) {
        console.error('Error al cargar publicaciones desde IndexedDB:', error);
    }
}

async function enviarPostAFirestore({ autor, contenido, timestamp = Date.now(), tiempo = null }) {
    const hora = tiempo || `Hoy · ${new Date(timestamp).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`;
    const docRef = await dbFirestore.collection(POSTS_COLLECTION).add({
        autor: autor.trim(),
        contenido: contenido.trim(),
        tiempo: hora,
        timestamp,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    return docRef.id;
}

async function procesarColaPendienteDesdeApp() {
    if (!navigator.onLine) return 0;

    const db = await initDB();
    const pendientes = await obtenerColaPendiente();
    let procesadas = 0;

    for (const op of pendientes) {
        try {
            if (op.tipo === 'CREAR_POST') {
                const firestoreId = await enviarPostAFirestore(op.payload);
                if (op.payload?.id) {
                    await vincularFirestoreIdLocal(op.payload.id, firestoreId);
                }
            } else if (op.tipo === 'ELIMINAR_POST' && op.payload?.firestoreId) {
                await dbFirestore.collection(POSTS_COLLECTION).doc(op.payload.firestoreId).delete();
            }

            await db.delete(QUEUE_STORE, op.id);
            procesadas++;
        } catch (error) {
            console.error(`Error al sincronizar operación #${op.id}:`, error);
        }
    }

    return procesadas;
}

async function solicitarSincronizacionSegundoPlano() {
    if (navigator.onLine) {
        await procesarColaPendienteDesdeApp();
        await cargarYRenderizarPosts();
    }

    if (!('serviceWorker' in navigator)) return;

    try {
        const registro = await navigator.serviceWorker.ready;
        if ('sync' in registro) {
            await registro.sync.register(SYNC_TAG);
            console.log(`Background Sync registrado con tag "${SYNC_TAG}".`);
        } else if (navigator.onLine && registro.active) {
            registro.active.postMessage({ type: 'TRIGGER_SYNC' });
        }
    } catch (error) {
        console.warn('No se pudo registrar Background Sync en este momento:', error);
    }
}

function iniciarEscuchaTiempoRealFirestore() {
    if (unsubscribeFirestore) {
        unsubscribeFirestore();
    }

    if (typeof dbFirestore === 'undefined') return;

    unsubscribeFirestore = dbFirestore
        .collection(POSTS_COLLECTION)
        .orderBy('createdAt', 'desc')
        .onSnapshot(async (snapshot) => {
            await sincronizarPostsDesdeFirestore(snapshot.docs);
            await cargarYRenderizarPosts();
        }, (error) => {
            console.error('Error en listener onSnapshot de Firestore:', error);
        });
}

document.addEventListener('DOMContentLoaded', async () => {
    const modal = document.getElementById('modal-post');
    const btnAbrirModal = document.getElementById('btn-abrir-modal');
    const btnCerrarModal = document.getElementById('btn-cerrar-modal');
    const btnCancelarPost = document.getElementById('btn-cancelar-post');
    const formPost = document.getElementById('form-post');
    const inputAutor = document.getElementById('input-autor');
    const inputContenido = document.getElementById('input-contenido');
    const contenedorFeed = document.getElementById('feed');
    const btnSync = document.getElementById('btn-sync');

    const abrirModal = () => {
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
        }
        if (inputAutor) {
            inputAutor.focus();
        }
    };

    const cerrarModal = () => {
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        if (formPost) {
            formPost.reset();
        }
    };

    btnAbrirModal?.addEventListener('click', abrirModal);
    btnCerrarModal?.addEventListener('click', cerrarModal);
    btnCancelarPost?.addEventListener('click', cerrarModal);

    if (formPost) {
        formPost.addEventListener('submit', async (e) => {
            e.preventDefault();
            const autor = inputAutor?.value.trim() || '';
            const contenido = inputContenido?.value.trim() || '';
            if (!autor || !contenido) return;

            const timestamp = Date.now();
            const tiempo = `Hoy · ${new Date(timestamp).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`;

            if (navigator.onLine) {
                try {
                    const firestoreId = await enviarPostAFirestore({ autor, contenido, timestamp, tiempo });
                    await agregarPostLocal({
                        autor,
                        contenido,
                        firestoreId,
                        sincronizado: true,
                        timestamp,
                        tiempo
                    }, { encolarSync: false });
                } catch (err) {
                    console.warn('Fallo directo a Firestore, guardando en cola local:', err);
                    await agregarPostLocal({ autor, contenido, sincronizado: false, timestamp, tiempo }, { encolarSync: true });
                    await solicitarSincronizacionSegundoPlano();
                }
            } else {
                await agregarPostLocal({ autor, contenido, sincronizado: false, timestamp, tiempo }, { encolarSync: true });
                await solicitarSincronizacionSegundoPlano();
            }

            cerrarModal();
            await cargarYRenderizarPosts();
        });
    }

    if (contenedorFeed) {
        contenedorFeed.addEventListener('click', async (e) => {
            const btnEliminar = e.target.closest('[data-eliminar-id]');
            if (!btnEliminar) return;

            const id = btnEliminar.dataset.eliminarId;
            const firestoreId = await eliminarPostLocal(id, { encolarSync: !navigator.onLine });

            if (navigator.onLine && firestoreId) {
                try {
                    await dbFirestore.collection(POSTS_COLLECTION).doc(firestoreId).delete();
                } catch (err) {
                    console.warn('Error al eliminar en Firestore:', err);
                }
            } else if (!navigator.onLine) {
                await solicitarSincronizacionSegundoPlano();
            }

            await cargarYRenderizarPosts();
        });
    }

    if (btnSync) {
        btnSync.addEventListener('click', async () => {
            await solicitarSincronizacionSegundoPlano();
            await cargarYRenderizarPosts();
            const pendientes = await contarPendientesSync();
            alert(`Feed sincronizado. Operaciones pendientes en cola: ${pendientes}`);
        });
    }

    window.addEventListener('online', async () => {
        console.log('Conexión restablecida: sincronizando cola con Firestore...');
        await solicitarSincronizacionSegundoPlano();
        iniciarEscuchaTiempoRealFirestore();
    });

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', async (event) => {
            if (event.data?.type === 'SYNC_COMPLETED') {
                console.log(`Cola sincronizada (${event.data.procesadas} operación(es)).`);
                await cargarYRenderizarPosts();
            }
        });
    }

    await cargarYRenderizarPosts();
    if (navigator.onLine) {
        await procesarColaPendienteDesdeApp();
    }
    iniciarEscuchaTiempoRealFirestore();
});

if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
        .then(registro => {
            console.log('¡Éxito! Service Worker registrado correctamente.', registro);
        })
        .catch(error => {
            console.warn('Error al registrar el Service Worker:', error);
        });
} else {
    console.error('Este navegador no soporta Service Workers.');
}