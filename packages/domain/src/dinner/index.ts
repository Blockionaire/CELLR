/**
 * WHAT DO WE DRINK WITH DINNER: the old Wijnkelder app's pairing, without AI and without a request. An entry of its
 * own (`@cellr/domain/dinner`), so that the dish texts and the grape table are only in the bundle of a client that
 * shows them. It does not reach the Sommelier's knowledge (`@cellr/domain/intelligence`), which stays on the server.
 */
export * from "./dishes";
export * from "./pair";
