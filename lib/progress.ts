// @hiaaryan: Whole percents only: a big scan reports thousands of times, and this passes on a
// hundred.
export function wholePercent(report: (progress: number) => void) {
  let last = -1;

  return (progress: number) => {
    const whole = Math.round(progress);
    if (whole === last) return;

    last = whole;
    report(whole);
  };
}
