const DB_NAME = 'naveens-prompt-library';
const DB_VERSION = 1;
const PROMPTS = 'prompts';
const CATEGORIES = 'categories';

export class StorageFault extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = 'StorageFault';
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new StorageFault('This browser does not provide local database storage. Your data has not been changed.'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROMPTS)) db.createObjectStore(PROMPTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(CATEGORIES)) db.createObjectStore(CATEGORIES, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(new StorageFault('The local library could not be opened. Writes are disabled so your data is not reset.', request.error));
    request.onblocked = () => reject(new StorageFault('The local library is busy in another tab. Close the other library tab and try again.'));
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new StorageFault(storageErrorMessage('The local save did not complete. Your draft is still available.', tx.error), tx.error));
    tx.onabort = () => reject(new StorageFault('The local save was interrupted. Your draft is still available.', tx.error));
  });
}

function storageErrorMessage(fallback, error) {
  if (error?.name === 'QuotaExceededError') return 'Browser storage is full. Free up space and try again. Your existing data was not changed.';
  return fallback;
}

function requireText(value, field, maxLength) {
  if (typeof value !== 'string' || !value.trim()) throw new StorageFault(`${field} is required.`);
  if (value.length > maxLength) throw new StorageFault(`${field} is too long.`);
}

function validatePromptForWrite(prompt) {
  requireText(prompt?.id, 'Prompt ID', 200);
  requireText(prompt?.title, 'Prompt title', 200);
  if (typeof prompt.content !== 'string') throw new StorageFault('Prompt content is invalid.');
  if (prompt.content.length > 2_000_000) throw new StorageFault('Prompt content is too large.');
  if (prompt.categoryId !== null && typeof prompt.categoryId !== 'string') throw new StorageFault('Prompt category is invalid.');
  if (typeof prompt.important !== 'boolean' || !Number.isFinite(Date.parse(prompt.createdAt)) || !Number.isFinite(Date.parse(prompt.updatedAt))) throw new StorageFault('Prompt metadata is invalid.');
}

function validateCategoryForWrite(category) {
  requireText(category?.id, 'Category ID', 200);
  requireText(category?.name, 'Category name', 48);
  if (category.parentId !== null && typeof category.parentId !== 'string') throw new StorageFault('Category parent is invalid.');
  if (!Number.isInteger(category.colorIndex) || !Number.isFinite(Date.parse(category.createdAt))) throw new StorageFault('Category metadata is invalid.');
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new StorageFault('The local library could not be read.', request.error));
  });
}

export async function readLibrary() {
  const db = await openDb();
  try {
    const tx = db.transaction([PROMPTS, CATEGORIES], 'readonly');
    const [prompts, categories] = await Promise.all([
      requestValue(tx.objectStore(PROMPTS).getAll()),
      requestValue(tx.objectStore(CATEGORIES).getAll()),
    ]);
    return { prompts, categories };
  } finally {
    db.close();
  }
}

export async function savePrompt(prompt) {
  validatePromptForWrite(prompt);
  const db = await openDb();
  try {
    const tx = db.transaction(PROMPTS, 'readwrite');
    tx.objectStore(PROMPTS).put(prompt);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function deletePrompt(id) {
  const db = await openDb();
  try {
    const tx = db.transaction(PROMPTS, 'readwrite');
    tx.objectStore(PROMPTS).delete(id);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function saveCategory(category) {
  validateCategoryForWrite(category);
  const db = await openDb();
  try {
    const tx = db.transaction(CATEGORIES, 'readwrite');
    tx.objectStore(CATEGORIES).put(category);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function removeCategory(id, promptIds = []) {
  const db = await openDb();
  try {
    const tx = db.transaction([PROMPTS, CATEGORIES], 'readwrite');
    tx.objectStore(CATEGORIES).delete(id);
    const promptStore = tx.objectStore(PROMPTS);
    promptIds.forEach((promptId) => promptStore.delete(promptId));
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function commitLibrary(prompts, categories) {
  const db = await openDb();
  try {
    const tx = db.transaction([PROMPTS, CATEGORIES], 'readwrite');
    const promptStore = tx.objectStore(PROMPTS);
    const categoryStore = tx.objectStore(CATEGORIES);
    promptStore.clear(); categoryStore.clear();
    categories.forEach((category) => categoryStore.put(category));
    prompts.forEach((prompt) => promptStore.put(prompt));
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export function getPreferences() {
  try {
    return JSON.parse(localStorage.getItem('npl-preferences') || '{}');
  } catch {
    return {};
  }
}

export function savePreferences(patch) {
  const current = getPreferences();
  localStorage.setItem('npl-preferences', JSON.stringify({ ...current, ...patch }));
}

export function getDraft() {
  try { return JSON.parse(localStorage.getItem('npl-active-draft') || 'null'); }
  catch { return null; }
}

export function saveDraft(draft) {
  localStorage.setItem('npl-active-draft', JSON.stringify(draft));
}

export function clearDraft() {
  localStorage.removeItem('npl-active-draft');
}

function validPrompt(prompt, categoryIds) {
  return prompt && typeof prompt.id === 'string' && prompt.id.length > 0
    && typeof prompt.title === 'string' && prompt.title.trim().length > 0
    && typeof prompt.content === 'string'
    && (prompt.categoryId === null || categoryIds.has(prompt.categoryId))
    && typeof prompt.important === 'boolean'
    && Number.isFinite(Date.parse(prompt.createdAt))
    && Number.isFinite(Date.parse(prompt.updatedAt));
}

export function validateLibrary(data) {
  if (!data || !Array.isArray(data.prompts) || !Array.isArray(data.categories)) throw new Error('The library is missing its prompt or category list.');
  const categoryIds = new Set(); const categoryNames = new Set();
  for (const category of data.categories) {
    if (!category || typeof category.id !== 'string' || !category.id || typeof category.name !== 'string' || !category.name.trim() || !Number.isInteger(category.colorIndex) || !Number.isFinite(Date.parse(category.createdAt))) throw new Error('A category is incomplete.');
    const name = category.name.trim().toLocaleLowerCase();
    if (categoryIds.has(category.id) || categoryNames.has(name)) throw new Error('The library contains duplicate category IDs or names.');
    categoryIds.add(category.id); categoryNames.add(name);
  }
  const promptIds = new Set(); const titles = new Set();
  for (const prompt of data.prompts) {
    if (!validPrompt(prompt, categoryIds)) throw new Error('A prompt is incomplete or points to a missing category.');
    const title = prompt.title.trim().toLocaleLowerCase();
    if (promptIds.has(prompt.id) || titles.has(title)) throw new Error('The library contains duplicate prompt IDs or titles.');
    promptIds.add(prompt.id); titles.add(title);
  }
  return data;
}

export function validateCurrentLibrary(data) {
  try { return validateLibrary(data); }
  catch (error) { throw new StorageFault(`The local library failed its integrity check: ${error.message} Writes are disabled; data was not reset.`, error); }
}

export async function preserveAccessibleDatabase() {
  const original = await readLibrary();
  const suffix = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `${DB_NAME}-damaged-${suffix}`;
  await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PROMPTS, { keyPath: 'id' });
      request.result.createObjectStore(CATEGORIES, { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction([PROMPTS, CATEGORIES], 'readwrite');
      original.prompts.forEach((p) => tx.objectStore(PROMPTS).put(p));
      original.categories.forEach((c) => tx.objectStore(CATEGORIES).put(c));
      tx.oncomplete = () => { db.close(); resolve(name); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
  return name;
}
