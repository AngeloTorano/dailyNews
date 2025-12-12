export async function generateSummary({ text }) {
  // Removed AI provider logic; use simple local truncation only
  return text.length > 300 ? text.slice(0, 300) + '…' : text;
}
