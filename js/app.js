// js/app.js - App Shell, Service Worker, IndexedDB, Background Sync y Renderizado Dinámico (CSR)

console.log('App Shell de DevConnect inicializado correctamente.');

const SYNC_TAG = 'sync-posts';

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
                            <p class="text-xs text-gray-500">ID: ${post.id} · ${escaparHTML(post.tiempo)}</p>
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

async function solicitarSincronizacionSegundoPlano() {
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

document.addEventListener('DOMContentLoaded', async() => {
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

    if (btnAbrirModal) {
        btnAbrirModal.addEventListener('click', abrirModal);
    }

    if (btnCerrarModal) {
        btnCerrarModal.addEventListener('click', cerrarModal);
    }

    if (btnCancelarPost) {
        btnCancelarPost.addEventListener('click', cerrarModal);
    }

    if (formPost) {
        formPost.addEventListener('submit', async(e) => {
            e.preventDefault();
            if (!inputAutor || !inputContenido) return;
            if (!inputAutor.value.trim() || !inputContenido.value.trim()) return;

            await agregarPost({
                autor: inputAutor.value,
                contenido: inputContenido.value
            });

            await solicitarSincronizacionSegundoPlano();

            cerrarModal();
            await cargarYRenderizarPosts();
        });
    }

    if (contenedorFeed) {
        contenedorFeed.addEventListener('click', async(e) => {
            const btnEliminar = e.target.closest('[data-eliminar-id]');
            if (!btnEliminar) return;

            const id = btnEliminar.dataset.eliminarId;
            await eliminarPost(id);
            await solicitarSincronizacionSegundoPlano();
            await cargarYRenderizarPosts();
        });
    }

    if (btnSync) {
        btnSync.addEventListener('click', async() => {
            await solicitarSincronizacionSegundoPlano();
            await cargarYRenderizarPosts();
            const pendientes = await contarPendientesSync();
            alert(`Feed actualizado. Operaciones pendientes en cola: ${pendientes}`);
        });
    }

    window.addEventListener('online', async() => {
        console.log('Conexión restablecida: solicitando sincronización de cola...');
        await solicitarSincronizacionSegundoPlano();
        await cargarYRenderizarPosts();
    });

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', async(event) => {
            if (event.data?.type === 'SYNC_COMPLETED') {
                console.log(`Cola sincronizada (${event.data.procesadas} operación(es)).`);
                await cargarYRenderizarPosts();
            }
        });
    }

    await seedInitialPostsIfEmpty();
    await cargarYRenderizarPosts();
});

// Registro de Service Worker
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