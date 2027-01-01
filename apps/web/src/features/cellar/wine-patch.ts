import { grapeNotes, grapesEdit, type UpdateWine, type WineDetail } from "@cellr/domain";

/** The wine's part of the edit sheet, as typed. */
export interface WineForm {
  /** Only when it can be corrected (`producerEditable`). */
  producer?: string | undefined;
  name: string;
  region: string;
  /** "" for none. */
  country: string;
  appellation: string;
  /** With commas between them. */
  grapes: string;
}

/**
 * What the person changed, not checked yet. `wine`: as the form opened with it, never as it is by now: another member's
 * change is not undone by a field nobody touched. The app's form has the same rules (features/cellar/forms.ts there).
 */
export function winePatch(wine: WineDetail, form: WineForm): UpdateWine {
  const patch: UpdateWine = {};
  if (
    wine.producerEditable &&
    form.producer !== undefined &&
    form.producer.trim() !== wine.producer
  )
    Object.assign(patch, { producer: form.producer, producerWas: wine.producer });
  if (form.name.trim() !== wine.name) patch.name = form.name;
  if (form.region.trim() !== (wine.region ?? "")) patch.region = form.region;
  if (form.country !== (wine.countryCode ?? ""))
    patch.countryCode = form.country === "" ? null : form.country;
  if (form.appellation.trim() !== (wine.appellation ?? "")) patch.appellation = form.appellation;
  return { ...patch, ...grapesEdit(wine.grapes ?? [], form.grapes).patch };
}

/** Whether the form holds a grape that cannot be saved: said once, before the rest of it is saved. */
export const grapesToTell = (wine: WineDetail, grapes: string): boolean =>
  grapeNotes(grapes, false, wine.grapes).unknown.length > 0;
