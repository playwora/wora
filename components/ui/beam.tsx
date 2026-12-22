"use client";

import { BorderBeam } from "border-beam";

// @hiaaryan: The line beam around a card. Omitted means no beam at all; a boolean wraps the
// card and drives the animation, so a card that never looks anything up gets no wrapper.
export function Beam({
  active,
  children,
}: {
  active?: boolean;
  children: React.ReactNode;
}) {
  return active === undefined ? (
    children
  ) : (
    <BorderBeam size="line" active={active}>
      {children}
    </BorderBeam>
  );
}
