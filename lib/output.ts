"use client";

import { useEffect } from "react";

import { commands } from "@/bindings";

import { saved } from "./saved";

// @hiaaryan: `device` is null for whichever one the system is using.
export interface OutputChoice {
  device: string | null;
  exclusive: boolean;
}

const SYSTEM: OutputChoice = { device: null, exclusive: false };

// @hiaaryan: Not in the database: a device id only means something on the machine it was read on.
const [useChoice, chooseOutput] = saved("wora:output", SYSTEM);

export { chooseOutput };

export function useOutput() {
  const choice = useChoice();

  // @hiaaryan: The backend starts on the system's device, so it is told only of a choice actually
  // made.
  useEffect(() => {
    if (choice !== SYSTEM)
      void commands.output(choice.device, choice.exclusive);
  }, [choice]);

  return choice;
}
