export class DashboardError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function validateRule(input) {
  const keyword = typeof input?.keyword === 'string' && input.keyword.trim();
  const response = typeof input?.response === 'string' && input.response.trim();
  if (!keyword || keyword.length > 200 || !response || response.length > 2000) {
    throw new DashboardError(400, 'Isi kata kunci (maks. 200 karakter) dan jawaban (maks. 2.000 karakter).');
  }
  const { matchType = 'contains', active = true } = input;
  if (!['contains', 'exact', 'starts_with', 'whole_word'].includes(matchType) || typeof active !== 'boolean') {
    throw new DashboardError(400, 'Mode atau status kata kunci tidak valid.');
  }
  return { keyword, response, matchType, active };
}
