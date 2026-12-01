// Colours for the SVG charts. Presentation attributes carry the light theme, so an SVG
// exported or opened on its own looks right; classes let the chart frame's stylesheet
// restyle neutrals for Jira's dark theme. Status and type colours are vivid enough for both.

export const FONT = "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export const NEUTRAL = {
  fg: '#172B4D', // primary text
  fg2: '#505F79', // subtle text (4.6:1 on white)
  fg3: '#626F86',
  grid: '#EBECF0',
  gridStrong: '#DCDFE4',
  band: '#F7F8F9',
  lane: '#F1F2F4',
  surface: '#FFFFFF',
  link: '#8590A2',
  today: '#0C66E4',
};

export const TYPE_COLOR = {
  release: '#6E5DC6',
  launch: '#CD519D',
  customer: '#1D7AFC',
  contract: '#C25100',
  audit: '#227D9B',
  event: '#5B7F24',
  internal: '#758195',
};

// Diamond / marker fills: all at least 3:1 against white for graphics (WCAG 1.4.11).
export const STATUS_COLOR = {
  on_track: '#1F845A',
  at_risk: '#E56910',
  broken: '#C9372C',
  kept: '#6E5DC6',
  no_date: '#758195',
  cancelled: '#8590A2',
};

// Text for slack / status annotations (4.5:1 on white).
export const STATUS_TEXT = {
  on_track: '#216E4E',
  at_risk: '#A54800',
  broken: '#AE2E24',
  kept: '#5E4DB2',
  no_date: '#505F79',
  cancelled: '#505F79',
};

// Lozenge-style pills: [background, text].
export const STATUS_PILL = {
  on_track: ['#DCFFF1', '#216E4E'],
  at_risk: ['#FFF3EB', '#A54800'],
  broken: ['#FFECEB', '#AE2E24'],
  kept: ['#F3F0FF', '#5E4DB2'],
  no_date: ['#F1F2F4', '#44546F'],
  cancelled: ['#F1F2F4', '#44546F'],
};

export const LATE = { fill: '#FFECEB', stripe: '#C9372C', stroke: '#C9372C' };
export const SPARE = { fill: '#DCFFF1', stroke: '#22A06B' };

// Line colours for the slip chart: categorical, and deliberately not the red/green/orange used
// for status, so a line's colour never reads as "late" or "on track". Every line is labelled.
export const SERIES = ['#1D7AFC', '#6E5DC6', '#227D9B', '#CD519D', '#0055CC', '#946F00', '#943D73', '#44546F'];
