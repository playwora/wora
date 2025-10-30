export function log(message: string, type: "info" | "warn" | "error") {
  console[type]("Wora → " + message + " 👾");
}
