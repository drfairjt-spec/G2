export type UploadCategory = 'avatars' | 'covers' | 'portfolio' | 'posts' | 'receipts' | 'contracts' | 'resumes';

/**
 * Uploads a file (JPG, PNG, WEBP or PDF, up to 8 MB) and returns its served
 * URL ("/uploads/<category>/<name>"). Requires a signed-in session.
 */
export async function uploadFile(file: File, category: UploadCategory): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  const response = await fetch(`/api/upload/${category}`, {
    method: 'POST',
    body: formData,
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result?.error || 'بارگذاری فایل ناموفق بود');
  }
  return result.url;
}
