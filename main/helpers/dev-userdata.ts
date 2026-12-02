import { app } from "electron";

// Must be imported before anything that touches userData (database, logs).
// Development builds get their own data folder so testing never migrates or
// rescans the database of an installed copy of Wora.
if (process.env.NODE_ENV !== "production") {
  app.setPath("userData", `${app.getPath("userData")} (development)`);
}
