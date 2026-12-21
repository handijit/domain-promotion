import { library, patterns } from "@handijitcom/config/eslint";

// One layer per entry (section 21): where its code runs decides what it may import, and
// scripts/verify-build.mjs checks the same on the built files.
const NO_ELECTRON = {
  ...patterns.electron,
  message:
    "The package never imports Electron: the program opens the file and passes the connection in.",
};

const NO_COMPONENTS = {
  regex: "^(react(-dom)?(/.*)?|@handijitcom/(ui(/.*)?|app-kit/.+))$",
  message: "The package carries no components.",
};

export default [
  ...library({
    rootDir: import.meta.dirname,
    layers: {
      // The pure entry loads in every process: main, the data process, a preload and a page.
      index: {
        environment: "shared",
        files: ["lib/index.ts", "lib/shared/**/*.ts", "lib/types/**/*.ts"],
        zod: "forbid",
        restrict: [
          {
            group: [
              "@handijitcom/domain-promotion",
              "@handijitcom/domain-promotion/*",
            ],
            message:
              "The pure entry stands alone; it depends on no other entry.",
          },
          NO_COMPONENTS,
          NO_ELECTRON,
        ],
      },
      // The data process (Electron's utility process, or Node in a test): node:sqlite.
      sqlite: {
        environment: "main",
        zod: "forbid",
        restrict: [
          {
            group: [
              "../shared/*",
              "../types/*",
              "../index",
              "@handijitcom/domain-promotion/sqlite",
            ],
            message:
              "Import the pure entry by its published name: @handijitcom/domain-promotion.",
          },
          NO_COMPONENTS,
          NO_ELECTRON,
        ],
      },
    },
  }),
  {
    files: ["scripts/**/*.mjs"],
    rules: { "no-console": "off" },
  },
];
