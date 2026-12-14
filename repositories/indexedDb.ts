import {
  directionLabels,
  flickDirections,
  type Category,
  type DraftPhoto,
  type FlickDirection,
  type PhotoItem,
  type Place
} from '~/types/photo'
import type {
  CategoryRepository,
  PhotoRepository,
  PlaceRepository,
  Repositories
} from '~/repositories/types'

const DB_NAME = 'photo-flick-sorter'
const DB_VERSION = 3

type StoreName = 'categories' | 'drafts' | 'photos' | 'settings' | 'places'
type StoredImage = Blob | ArrayBuffer
type StoredDraftPhoto = DraftPhoto & { image: StoredImage }
type StoredPhotoItem = PhotoItem & { image: StoredImage }

export const defaultColors: Record<FlickDirection, string> = {
  up: '#1d4ed8',
  right: '#facc15',
  down: '#15803d',
  left: '#e879f9'
}

let dbPromise: Promise<IDBDatabase> | undefined

function createId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

async function normalizeImageForStorage(image: StoredImage) {
  return image instanceof Blob ? await image.arrayBuffer() : image
}

function restoreImageFromStorage(image: StoredImage, imageType: string) {
  return image instanceof Blob ? image : new Blob([image], { type: imageType || 'image/jpeg' })
}

function toDraft({ image: _image, ...draft }: StoredDraftPhoto): DraftPhoto {
  return draft
}

function toPhoto({ image: _image, ...photo }: StoredPhotoItem): PhotoItem {
  return photo
}

function openDb() {
  if (dbPromise) {
    return dbPromise
  }

  dbPromise = new Promise((resolve, reject) => {
    if (!import.meta.client || !('indexedDB' in window)) {
      reject(new Error('IndexedDB is not available in this browser.'))
      return
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result

      if (!db.objectStoreNames.contains('categories')) {
        const categories = db.createObjectStore('categories', { keyPath: 'id' })
        categories.createIndex('direction', 'direction', { unique: true })
      }

      if (!db.objectStoreNames.contains('drafts')) {
        db.createObjectStore('drafts', { keyPath: 'id' })
      }

      const photos = db.objectStoreNames.contains('photos')
        ? request.transaction!.objectStore('photos')
        : db.createObjectStore('photos', { keyPath: 'id' })

      if (!photos.indexNames.contains('categoryId')) {
        photos.createIndex('categoryId', 'categoryId')
      }
      if (!photos.indexNames.contains('createdAt')) {
        photos.createIndex('createdAt', 'createdAt')
      }
      if (!photos.indexNames.contains('placeId')) {
        photos.createIndex('placeId', 'placeId')
      }

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains('places')) {
        const places = db.createObjectStore('places', { keyPath: 'id' })
        places.createIndex('createdAt', 'createdAt')
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

  return dbPromise
}

async function withStore<T>(storeName: StoreName, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void) {
  const db = await openDb()

  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    const request = run(store)
    let value = undefined as T

    if (request) {
      request.onsuccess = () => {
        value = request.result
      }
      request.onerror = () => reject(request.error)
    }

    tx.oncomplete = () => resolve(value)
    tx.onerror = () => reject(tx.error)
  })
}

async function getAllFromStore<T>(storeName: StoreName) {
  return await withStore<T[]>(storeName, 'readonly', (store) => store.getAll())
}

async function seedCategories() {
  const existing = await getAllFromStore<Category>('categories')
  const seeded = await withStore<{ key: string; value: boolean } | undefined>(
    'settings',
    'readonly',
    (store) => store.get('category-seed')
  )

  if (seeded?.value) {
    return existing
  }

  if (existing.length > 0) {
    await withStore<IDBValidKey>('settings', 'readwrite', (store) => store.put({ key: 'category-seed', value: true }))
    return existing
  }

  const now = new Date().toISOString()
  const defaults: Category[] = flickDirections.map((direction) => ({
    id: createId('cat'),
    name: `${directionLabels[direction]}工程`,

    color: defaultColors[direction],
    direction,
    createdAt: now,
    updatedAt: now
  }))

  const db = await openDb()

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['categories', 'settings'], 'readwrite')
    const store = tx.objectStore('categories')
    const settings = tx.objectStore('settings')

    defaults.forEach((category) => store.put(category))
    settings.put({ key: 'category-seed', value: true })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })

  return defaults
}

const categoryRepository: CategoryRepository = {
  async list() {
    const categories = await seedCategories()
    return categories.sort((a, b) => flickDirections.indexOf(a.direction) - flickDirections.indexOf(b.direction))
  },

  async save(input) {
    const categories = await categoryRepository.list()
    const duplicated = categories.find((category) => category.direction === input.direction && category.id !== input.id)

    if (duplicated) {
      throw new Error(`${directionLabels[input.direction]}方向は「${duplicated.name}」に設定済みです。`)
    }

    const now = new Date().toISOString()
    const existing = input.id ? categories.find((category) => category.id === input.id) : undefined
    const category: Category = {
      id: input.id || createId('cat'),
      name: input.name.trim(),
      color: input.color,
      direction: input.direction,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    }

    await withStore<IDBValidKey>('categories', 'readwrite', (store) => store.put(category))
    return category
  },

  async delete(id) {
    await withStore<undefined>('categories', 'readwrite', (store) => store.delete(id))
  }
}

const placeRepository: PlaceRepository = {
  async list() {
    return await getAllFromStore<Place>('places')
  },

  async save(input) {
    const places = await placeRepository.list()
    const existing = input.id ? places.find((place) => place.id === input.id) : undefined

    const now = new Date().toISOString()
    const place: Place = {
      id: input.id || createId('place'),
      name: input.name.trim(),
      latitude: input.latitude,
      longitude: input.longitude,
      radiusMeters: input.radiusMeters,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    }

    await withStore<IDBValidKey>('places', 'readwrite', (store) => store.put(place))
    return place
  },

  async delete(id) {
    await withStore<undefined>('places', 'readwrite', (store) => store.delete(id))
  }
}

const photoRepository: PhotoRepository = {
  async addDraft(file, placeId) {
    const image = await normalizeImageForStorage(file)
    const draft: DraftPhoto = {
      id: createId('draft'),
      imageType: file.type || 'image/jpeg',
      placeId,
      createdAt: new Date().toISOString()
    }

    await withStore<IDBValidKey>('drafts', 'readwrite', (store) => store.put({ ...draft, image }))
    return draft
  },

  async listDrafts() {
    const drafts = await getAllFromStore<StoredDraftPhoto>('drafts')
    return drafts
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(toDraft)
  },

  async classify(draftId, direction) {
    const categories = await categoryRepository.list()
    const category = categories.find((item) => item.direction === direction)

    if (!category) {
      throw new Error(`${directionLabels[direction]}方向にカテゴリが設定されていません。`)
    }

    const draft = await withStore<StoredDraftPhoto | undefined>('drafts', 'readonly', (store) => store.get(draftId))

    if (!draft) {
      throw new Error('分類待ちの写真が見つかりません。')
    }

    const photo: PhotoItem = {
      id: createId('photo'),
      imageType: draft.imageType,
      categoryId: category.id,
      direction,
      placeId: draft.placeId,
      createdAt: new Date().toISOString()
    }

    const image = await normalizeImageForStorage(draft.image)
    await withStore<IDBValidKey>('photos', 'readwrite', (store) => store.put({ ...photo, image }))
    await withStore<undefined>('drafts', 'readwrite', (store) => store.delete(draftId))
    return photo
  },

  async list(filters = {}) {
    const { categoryId, placeId } = filters
    const photos = await getAllFromStore<StoredPhotoItem>('photos')

    return photos
      .filter((photo) =>
        (!categoryId || photo.categoryId === categoryId) &&
        (!placeId || photo.placeId === placeId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toPhoto)
  },

  async get(id) {
    const photo = await withStore<StoredPhotoItem | undefined>('photos', 'readonly', (store) => store.get(id))
    return photo ? toPhoto(photo) : undefined
  },

  async delete(id) {
    await withStore<undefined>('photos', 'readwrite', (store) => store.delete(id))
  },

  async getImageUrls(ids) {
    const urls = new Map<string, string>()

    for (const id of ids) {
      const stored =
        await withStore<StoredPhotoItem | undefined>('photos', 'readonly', (store) => store.get(id)) ||
        await withStore<StoredDraftPhoto | undefined>('drafts', 'readonly', (store) => store.get(id))

      if (stored) {
        urls.set(id, URL.createObjectURL(restoreImageFromStorage(stored.image, stored.imageType)))
      }
    }

    return urls
  },

  releaseImageUrl(url) {
    URL.revokeObjectURL(url)
  }
}

export const indexedDbRepositories: Repositories = {
  categoryRepository,
  placeRepository,
  photoRepository
}
