import { readSnapshot } from './collect.js';
import { createStore } from './store.js';
import { applyReviewedImports } from './reviewed-imports.js';
// CLI reports must use the same reviewed overlay as the live API.
export async function readEffectiveSnapshot() {
  const snapshot=await readSnapshot(),store=await createStore();
  try{return applyReviewedImports(snapshot,await store.list('reviewed-imports'));}
  finally{await store.close();}
}
