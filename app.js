/**
 * Soundboard Pro - Core Logic
 */

// --- State & DOM Elements ---
const DOM = {
    stopSoundsBtn: document.getElementById('stopSoundsBtn'),
    editImageBtn: document.getElementById('editImageBtn'),
    addSoundBtn: document.getElementById('addSoundBtn'),
    editToggleBtn: document.getElementById('editToggleBtn'),
    soundGrid: document.getElementById('soundGrid'),
    emptyState: document.getElementById('emptyState'),
    audioFileInput: document.getElementById('audioFileInput'),
    nameModal: document.getElementById('nameModal'),
    soundNameInput: document.getElementById('soundNameInput'),
    cancelModalBtn: document.getElementById('cancelModalBtn'),
    saveSoundBtn: document.getElementById('saveSoundBtn'),
    toastContainer: document.getElementById('toastContainer'),
    soundTagInput: document.getElementById('soundTagInput'),
    tagSuggestions: document.getElementById('tagSuggestions'),
    tagFilterBtn: document.getElementById('tagFilterBtn'),
    tagDropdown: document.getElementById('tagDropdown')
};

let db;
let currentPendingAudioFile = null;
let isEditMode = false;
let isEditImageMode = false;
let activeAudioElements = [];
let targetSoundForImage = null; // Stores the ID of the sound being edited
let renameTargetId = null;
let currentTagFilter = 'all';

function openRenameModal(id, currentName, currentTag) {
    renameTargetId = id;
    DOM.soundNameInput.value = currentName;
    DOM.soundTagInput.value = currentTag || '';
    DOM.nameModal.querySelector('h2').textContent = "Rename Sound";
    DOM.nameModal.querySelector('p').textContent = "Enter a new name for this sound.";
    DOM.nameModal.classList.remove('hidden');
    DOM.soundNameInput.focus();
    DOM.soundNameInput.select();
}

// A hidden input specifically for the "Add Picture" flow
const hiddenImageInput = document.createElement('input');
hiddenImageInput.type = 'file';
hiddenImageInput.accept = 'image/*';
hiddenImageInput.style.display = 'none';
document.body.appendChild(hiddenImageInput);

// --- Database Logic (IndexedDB) ---
const DB_NAME = 'SoundboardDB';
const STORE_NAME = 'sounds';
const DB_VERSION = 1;

function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = (event) => {
            console.error("Database error: ", event.target.error);
            showToast("Failed to open local database");
            reject(event.target.error);
        };

        request.onsuccess = (event) => {
            db = event.target.result;
            resolve(db);
        };

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                // Key path is id (timestamp), name is the display name, blob is the audio data, gradient is the visual style
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };
    });
}

function saveSoundToDB(soundData) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.put(soundData); // Use put instead of add to allow updating

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function getAllSoundsFromDB() {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function deleteSoundFromDB(id) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.delete(id);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

function getSoundFromDB(id) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(id);

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// --- UI Logic ---

function getRandomGradient() {
    const gradients = ['var(--grad-1)', 'var(--grad-2)', 'var(--grad-3)', 'var(--grad-4)', 'var(--grad-5)', 'var(--grad-6)'];
    return gradients[Math.floor(Math.random() * gradients.length)];
}

function createSoundCard(soundData) {
    const container = document.createElement('div');
    container.className = 'sound-btn-container';
    container.dataset.id = soundData.id;
    if (isEditMode) container.draggable = true;

    const btn = document.createElement('button');
    btn.className = 'sound-btn';
    btn.style.setProperty('--grad', soundData.gradient || getRandomGradient());
    
    // Make sure we revoke the old image URL when deleting later
    if (soundData.imageBlob) {
        const url = URL.createObjectURL(soundData.imageBlob);
        btn.style.backgroundImage = `url("${url}")`;
        btn.classList.add('has-image');
        // Store URL string on the object to revoke it on delete
        soundData._localImageUrl = url;
    }
    
    const span = document.createElement('span');
    span.textContent = soundData.name;
    btn.appendChild(span);

    // Audio Object
    const audioUrl = URL.createObjectURL(soundData.blob);
    const audio = new Audio(audioUrl);
    
    let lastClickTime = 0;

    // Play logic (or Edit Image logic)
    btn.addEventListener('click', (e) => {
        if (isEditMode) {
            const currentTime = new Date().getTime();
            // Double tap threshold of 400ms
            if (currentTime - lastClickTime < 400) {
                openRenameModal(soundData.id, soundData.name, soundData.tag);
            }
            lastClickTime = currentTime;
            return;
        }

        if (isEditImageMode) {
            // We are assigning an image to this specific button
            targetSoundForImage = soundData.id;
            hiddenImageInput.click();
            return;
        }

        // Normal play behavior
        const clonedAudio = audio.cloneNode();
        clonedAudio.play().catch(err => console.error("Playback error:", err));
        
        btn.classList.add('playing');
        activeAudioElements.push(clonedAudio);

        clonedAudio.onended = () => {
            btn.classList.remove('playing');
            activeAudioElements = activeAudioElements.filter(a => a !== clonedAudio);
        };
    });

    // Delete Button logic
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-btn';
    deleteBtn.innerHTML = '&times;';
    deleteBtn.title = 'Delete Sound';
    
    deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
            await deleteSoundFromDB(soundData.id);
            container.remove();
            if (soundData._localImageUrl) URL.revokeObjectURL(soundData._localImageUrl);
            URL.revokeObjectURL(audioUrl);
            await updateTagUI();
            updateEmptyState();
            showToast("Sound deleted");
        } catch (err) {
            console.error(err);
            showToast("Failed to delete sound");
        }
    });

    container.appendChild(btn);
    container.appendChild(deleteBtn);
    return container;
}

function updateEmptyState() {
    if (DOM.soundGrid.children.length === 0) {
        DOM.emptyState.classList.remove('hidden');
    } else {
        DOM.emptyState.classList.add('hidden');
    }
}

async function renderGrid() {
    DOM.soundGrid.innerHTML = ''; // clear
    try {
        const sounds = await getAllSoundsFromDB();
        sounds.sort((a, b) => {
            if (a.orderIndex !== undefined && b.orderIndex !== undefined) {
                return a.orderIndex - b.orderIndex;
            }
            return a.id - b.id; // fallback to timestamp
        });
        sounds.forEach(sound => {
            if (currentTagFilter !== 'all') {
                if (!sound.tag || sound.tag.trim() !== currentTagFilter) {
                    return;
                }
            }
            const card = createSoundCard(sound);
            DOM.soundGrid.appendChild(card);
        });
        updateEmptyState();
    } catch (err) {
        console.error("Error rendering grid", err);
        showToast("Error loading sounds");
    }
}

function toggleEditMode() {
    isEditMode = !isEditMode;
    if (isEditMode) {
        if (isEditImageMode) toggleEditImageMode(); // turn off other mode
        DOM.soundGrid.classList.add('edit-mode');
        DOM.editToggleBtn.classList.add('active');
        DOM.editToggleBtn.textContent = 'Done Editing';
        Array.from(DOM.soundGrid.children).forEach(child => child.draggable = true);
    } else {
        DOM.soundGrid.classList.remove('edit-mode');
        DOM.editToggleBtn.classList.remove('active');
        DOM.editToggleBtn.textContent = 'Edit Mode';
        Array.from(DOM.soundGrid.children).forEach(child => child.draggable = false);
    }
}

function toggleEditImageMode() {
    isEditImageMode = !isEditImageMode;
    if (isEditImageMode) {
        if (isEditMode) toggleEditMode(); // turn off other mode
        DOM.soundGrid.classList.add('edit-image-mode');
        DOM.editImageBtn.classList.add('active');
        DOM.editImageBtn.textContent = 'Done Pictures';
        showToast("Click a button to add/change its picture");
    } else {
        DOM.soundGrid.classList.remove('edit-image-mode');
        DOM.editImageBtn.classList.remove('active');
        DOM.editImageBtn.textContent = 'Add Picture';
        targetSoundForImage = null;
    }
}

// --- Event Listeners ---

DOM.addSoundBtn.addEventListener('click', () => {
    DOM.audioFileInput.click();
});

DOM.editToggleBtn.addEventListener('click', toggleEditMode);
DOM.editImageBtn.addEventListener('click', toggleEditImageMode);

DOM.audioFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('audio/')) {
        showToast("Please select a valid audio file.");
        return;
    }

    currentPendingAudioFile = file;
    DOM.nameModal.querySelector('h2').textContent = "Name your sound";
    DOM.nameModal.querySelector('p').textContent = "Give your new sound snippet a catchy name.";
    DOM.nameModal.classList.remove('hidden');
    
    // Suggest a name based on filename
    let suggestedName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
    suggestedName = suggestedName.charAt(0).toUpperCase() + suggestedName.slice(1);
    DOM.soundNameInput.value = suggestedName;
    DOM.soundTagInput.value = '';
    DOM.soundNameInput.focus();
    DOM.soundNameInput.select();
    
    DOM.audioFileInput.value = ''; 
});

// --- Image Application Logic ---
hiddenImageInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file || !file.type.startsWith('image/') || !targetSoundForImage) return;

    try {
        // Fetch existing sound
        const soundData = await getSoundFromDB(targetSoundForImage);
        if (!soundData) throw new Error("Sound not found");

        // Update with new image
        soundData.imageBlob = file;
        await saveSoundToDB(soundData);
        
        // Re-render
        await renderGrid();
        showToast("Picture applied successfully!");
    } catch (err) {
        console.error("Failed to apply image", err);
        showToast("Failed to save picture.");
    } finally {
        hiddenImageInput.value = ''; // reset
        targetSoundForImage = null;
    }
});

function closeNameModal() {
    DOM.nameModal.classList.add('hidden');
    currentPendingAudioFile = null;
    renameTargetId = null;
    DOM.soundNameInput.value = '';
    DOM.soundTagInput.value = '';
}

DOM.cancelModalBtn.addEventListener('click', closeNameModal);

DOM.saveSoundBtn.addEventListener('click', async () => {
    const name = DOM.soundNameInput.value.trim();
    const tag = DOM.soundTagInput.value.trim();

    if (renameTargetId) {
        if (!name) {
            showToast("Please enter a name.");
            return;
        }
        try {
            const soundData = await getSoundFromDB(renameTargetId);
            if (soundData) {
                soundData.name = name;
                soundData.tag = tag;
                await saveSoundToDB(soundData);
                const container = document.querySelector(`.sound-btn-container[data-id="${renameTargetId}"]`);
                if (container) {
                    container.querySelector('.sound-btn span').textContent = name;
                    
                    // We need to update the data object's properties natively for next time it's clicked without reload
                    soundData.name = name; 
                }
                await updateTagUI();
                await renderGrid();
                showToast("Sound updated successfully!");
            }
            closeNameModal();
        } catch (err) {
            console.error("Error updating sound", err);
            showToast("Failed to update sound.");
        }
        return;
    }

    if (!name || !currentPendingAudioFile) {
        showToast("Please enter a name for the sound.");
        return;
    }

    const newSound = {
        id: Date.now(),
        name: name,
        tag: tag,
        blob: currentPendingAudioFile,
        imageBlob: null,
        gradient: getRandomGradient(),
        orderIndex: DOM.soundGrid.children.length
    };

    try {
        await saveSoundToDB(newSound);
        await updateTagUI();
        await renderGrid();
        closeNameModal();
        showToast("Sound added successfully!");
    } catch (err) {
        console.error("Error saving sound", err);
        showToast("Failed to save sound. Storage might be full.");
    }
});

// Handle enter key in input
DOM.soundNameInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        DOM.saveSoundBtn.click();
    }
});
DOM.soundTagInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        DOM.saveSoundBtn.click();
    }
});

// Dropdown filtering behavior
DOM.tagFilterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    DOM.tagDropdown.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.tag-filter-container')) {
        DOM.tagDropdown.classList.add('hidden');
    }
});

DOM.tagDropdown.addEventListener('click', async (e) => {
    if (e.target.classList.contains('dropdown-item')) {
        currentTagFilter = e.target.dataset.tag;
        DOM.tagDropdown.classList.add('hidden');
        await updateTagUI();
        await renderGrid();
    }
});

// --- Utilities ---
function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    
    DOM.toastContainer.appendChild(toast);
    
    // Remove after 3 seconds
    setTimeout(() => {
        toast.classList.add('fade-out');
        toast.addEventListener('animationend', () => {
            toast.remove();
        });
    }, 3000);
}

function stopAllSounds() {
    if (activeAudioElements.length > 0) {
        activeAudioElements.forEach(audio => {
            audio.pause();
            audio.currentTime = 0;
        });
        activeAudioElements = [];
        
        // Remove playing classes
        document.querySelectorAll('.sound-btn.playing').forEach(btn => {
            btn.classList.remove('playing');
        });
        
        showToast("Stopped all sounds");
    }
}

DOM.stopSoundsBtn.addEventListener('click', stopAllSounds);

// Global hotkey to stop all sounds (Escape)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (!DOM.nameModal.classList.contains('hidden')) {
            closeNameModal();
            return;
        }
        
        stopAllSounds();
    }
});

// --- Drag and Drop Logic ---
let draggedItem = null;

DOM.soundGrid.addEventListener('dragstart', (e) => {
    if (!isEditMode) return;
    draggedItem = e.target.closest('.sound-btn-container');
    if (!draggedItem) return;
    
    // Use timeout to let the browser grab the native ghost image first
    setTimeout(() => {
        draggedItem.classList.add('dragging');
    }, 0);
    e.dataTransfer.effectAllowed = 'move';
});

DOM.soundGrid.addEventListener('dragover', (e) => {
    if (!isEditMode || !draggedItem) return;
    e.preventDefault(); // Necessary to allow dropping
    const target = e.target.closest('.sound-btn-container');
    if (target && target !== draggedItem) {
        target.classList.add('drag-over');
    }
});

DOM.soundGrid.addEventListener('dragleave', (e) => {
    if (!isEditMode) return;
    const target = e.target.closest('.sound-btn-container');
    if (target) {
        target.classList.remove('drag-over');
    }
});

DOM.soundGrid.addEventListener('drop', async (e) => {
    if (!isEditMode || !draggedItem) return;
    e.preventDefault();
    
    const target = e.target.closest('.sound-btn-container');
    if (target) {
        target.classList.remove('drag-over');
    }

    if (target && target !== draggedItem) {
        const children = Array.from(DOM.soundGrid.children);
        const draggedIndex = children.indexOf(draggedItem);
        const targetIndex = children.indexOf(target);
        
        if (targetIndex > draggedIndex) {
            target.after(draggedItem);
        } else {
            target.before(draggedItem);
        }
        
        await saveNewOrder();
    }
});

DOM.soundGrid.addEventListener('dragend', () => {
    if (!isEditMode) return;
    if (draggedItem) draggedItem.classList.remove('dragging');
    draggedItem = null;
    DOM.soundGrid.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
});

async function saveNewOrder() {
    const newItems = Array.from(DOM.soundGrid.children);
    for (let i = 0; i < newItems.length; i++) {
        const id = Number(newItems[i].dataset.id);
        const soundData = await getSoundFromDB(id);
        if (soundData) {
            soundData.orderIndex = i;
            await saveSoundToDB(soundData);
        }
    }
}

// --- Initialization ---
async function updateTagUI() {
    try {
        const sounds = await getAllSoundsFromDB();
        const tags = new Set();
        sounds.forEach(s => {
            if (s.tag && s.tag.trim() !== '') {
                tags.add(s.tag.trim());
            }
        });

        const sortedTags = Array.from(tags).sort();

        // Update datalist
        DOM.tagSuggestions.innerHTML = '';
        sortedTags.forEach(tag => {
            const option = document.createElement('option');
            option.value = tag;
            DOM.tagSuggestions.appendChild(option);
        });

        // Update dropdown menu
        DOM.tagDropdown.innerHTML = '<button class="dropdown-item ' + (currentTagFilter === 'all' ? 'active' : '') + '" data-tag="all">All</button>';
        sortedTags.forEach(tag => {
            const btn = document.createElement('button');
            btn.className = 'dropdown-item ' + (currentTagFilter === tag ? 'active' : '');
            btn.dataset.tag = tag;
            btn.textContent = tag;
            DOM.tagDropdown.appendChild(btn);
        });
        
        // Update Filter button text
        DOM.tagFilterBtn.textContent = `Tag: ${currentTagFilter === 'all' ? 'All' : currentTagFilter} ▾`;

    } catch (err) {
        console.error("Error updating tags", err);
    }
}

async function init() {
    try {
        await initDB();
        await updateTagUI();
        await renderGrid();
    } catch (err) {
        console.error("Initialization failed", err);
        showToast("Failed to initialize app.");
    }
}

// Start the app when DOM is ready
document.addEventListener('DOMContentLoaded', init);
