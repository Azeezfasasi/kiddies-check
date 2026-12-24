/**
 * Settings for the teaching assistant's class performance data (see performanceMath.ts and
 * get_class_performance in tools.ts). Every percentage here is out of 100, compared after each
 * score has been converted with its own maximum.
 *
 * No imports on purpose: the tests load this file directly with Node.
 */

/** Performance levels. Below needsSupportBelow: Needs support; from advancedFrom: Advanced; between: On track. */
export const PERFORMANCE_LEVELS = {
  needsSupportBelow: 50,
  advancedFrom: 75,
};

export const PERFORMANCE_DATA = {
  /** How many of the most recent assessments the trend is drawn from. */
  trendAssessments: 6,
  /** Assessments sat by fewer students than this (or half of those assessed, if lower) are left out of the trend. */
  trendMinStudents: 5,
  /** A change in the class average smaller than this (percentage points) counts as steady. */
  steadyWithin: 5,
  /** Fewer students assessed than this: the figures are flagged as covering few students. */
  fewStudents: 5,
  /** Less than this share of the class assessed: flagged as partial coverage. */
  partialCoverage: 0.6,
  /** Newest score older than this many days: flagged as old. */
  staleAfterDays: 42,
  /** Most recent assessments read per class and subject. */
  maxRecords: 2000,
};

export type PerformanceLevels = typeof PERFORMANCE_LEVELS;
export type PerformanceDataSettings = typeof PERFORMANCE_DATA;
