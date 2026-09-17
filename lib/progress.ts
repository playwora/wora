// @hiaaryan: `scan` reports once per file found, which is far more often than anything
// downstream can use. Whole percents only, so a big library is not thousands of updates.
export function wholePercent(report: (progress: number) => void) {
  let last = -1;

  return (progress: number) => {
    const whole = Math.round(progress);
    if (whole === last) return;

    last = whole;
    report(whole);
  };
}
