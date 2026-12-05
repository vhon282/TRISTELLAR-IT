import { getApiCandidateUrls } from './apiOrigin';
import type { AssetPhotoInput } from '../utils/assetPhotos';

export interface RemoteAssetPhotoResult {
  id?: string;
  photoUrl: string;
  matched: boolean;
  matchedBy?: string;
}

export async function resolveAssetPhotosViaApi(
  assets: Array<AssetPhotoInput & { id?: string }>,
  accessToken: string
): Promise<RemoteAssetPhotoResult[] | null> {
  if (!accessToken || assets.length === 0) return null;
  const candidates = getApiCandidateUrls('/api/asset-photo/resolve');

  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          assets: assets.slice(0, 50).map((a) => ({
            id: a.id,
            serialNumber: a.serialNumber || '',
            brand: a.brand || '',
            model: a.model || '',
            equipmentName: a.equipmentName || '',
            specification: a.specification || '',
            category: a.category || '',
            notes: a.notes || '',
          })),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { results?: RemoteAssetPhotoResult[] };
        if (Array.isArray(data.results)) {
          return data.results;
        }
      }
      if (res.status === 401) {
        return null;
      }
    } catch {
      // try next candidate URL
    }
  }
  return null;
}
