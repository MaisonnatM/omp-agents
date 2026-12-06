import type { ChangeRule, Rule } from "./rule";
import { desktopIconPair, vendoredUiPatches } from "./rules/changed-together";
import { changelogFormat } from "./rules/changelog-format";
import { desktopSeam } from "./rules/desktop-seam";
import { docLines } from "./rules/doc-lines";
import { fileHeader } from "./rules/file-header";
import { fileSize } from "./rules/file-size";
import { glossaryTerms } from "./rules/glossary-terms";
import { keymapOwner } from "./rules/keymap-owner";
import { ompSeam } from "./rules/omp-seam";
import { sharedSeam } from "./rules/shared-seam";
import { uiSdkOnly } from "./rules/ui-sdk-only";
import { uiSlop } from "./rules/ui-slop";

/** Every rule `scripts/lint/run.ts` runs; add a rule's module here with its canary. */
export const RULES: Rule[] = [changelogFormat, desktopSeam, docLines, fileHeader, fileSize, glossaryTerms, keymapOwner, ompSeam, sharedSeam, uiSdkOnly, uiSlop];

/** Every change rule `scripts/lint/run.ts` runs when given `--base`; add a rule's module here with its canary. */
export const CHANGE_RULES: ChangeRule[] = [desktopIconPair, vendoredUiPatches];
