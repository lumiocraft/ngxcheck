const COLOR = { error: '\x1b[31m', warning: '\x1b[33m', note: '\x1b[36m' };
const RESET = '\x1b[0m';

export function formatFindings(findings, options = {}) {
  const color = options.color ?? false;
  const paint = (text, level) => (color ? `${COLOR[level] || ''}${text}${RESET}` : text);
  const lines = [];
  const width = Math.max('warning'.length, ...findings.map((f) => f.level.length));

  let currentFile = null;
  for (const finding of findings) {
    if (finding.file && finding.file !== currentFile) {
      if (lines.length > 0) lines.push('');
      lines.push(finding.file);
      currentFile = finding.file;
    }
    const level = paint(finding.level.padEnd(width), finding.level);
    const line = String(finding.line || '-').padStart(4);
    lines.push(`  ${level}  line ${line}  ${finding.rule}`);
    lines.push(`  ${' '.repeat(width)}  ${' '.repeat(9)}${finding.message}`);
  }
  return lines.join('\n');
}

export function formatSummary(counts, fileCount) {
  const parts = [];
  if (counts.error) parts.push(`${counts.error} error${counts.error === 1 ? '' : 's'}`);
  if (counts.warning) parts.push(`${counts.warning} warning${counts.warning === 1 ? '' : 's'}`);
  if (counts.note) parts.push(`${counts.note} note${counts.note === 1 ? '' : 's'}`);
  if (parts.length === 0) return `${fileCount} file${fileCount === 1 ? '' : 's'} checked, no findings`;
  return `${fileCount} file${fileCount === 1 ? '' : 's'} checked: ${parts.join(', ')}`;
}

export function exitCodeFor(counts, failOn = 'error') {
  if (failOn === 'never') return 0;
  if (counts.error > 0) return 1;
  if (failOn === 'warning' && counts.warning > 0) return 1;
  if (failOn === 'note' && (counts.warning > 0 || counts.note > 0)) return 1;
  return 0;
}
