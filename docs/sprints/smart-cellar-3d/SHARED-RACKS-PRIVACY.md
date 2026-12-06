# Shared Racks — privacy notice text and the owner's legal decisions

For the owner. CELLR's user-facing privacy information is kept outside the app (`docs/BETA-CHECKLIST.md`,
`docs/BETA-OPERATIONS.md` §6). Below is a section for it, in Dutch and in English, written from what the code does
(ADR-010 §5, §6, §7, §15). It is a draft for the owner and whoever advises CELLR on privacy: **not legal advice**.
Placeholders are in `[square brackets]`; fill them in once the decisions at the end are taken. Publish it before
anyone outside a pilot can use Shared Racks.

## Nederlands

### Gedeelde kasten

Met een gedeelde kast gebruik je samen met mensen buiten je huishouden één echte wijnkast, bijvoorbeeld op kantoor.
Elke fles blijft van degene die haar erin zette.

**Wat de andere leden van de kast zien**

- Je naam en je accountnaam (`@naam`), en of je eigenaar (beheerder) of lid bent.
- Welke flessen in de kast staan, op welke plek, en van wie ze zijn.
- Van jouw flessen in de kast: producent, wijn, jaargang, soort, streek, land en flesformaat.
- De geschiedenis van de kast vanaf het moment dat zij erbij kwamen: wie een fles erin zette, verplaatste of eruit
  haalde, en wanneer. Wat er gebeurde voordat iemand lid werd, ziet die persoon niet.
- Als jij of iemand van je huishouden een fles uit de kast thuis opent, weggeeft of een eigen plek geeft, zien de
  leden dát het gebeurde en van wie de fles was. Als dat iemand van je huishouden was die geen lid van de kast is,
  zien ze niet wie.

**Wat privé blijft**

Al het andere van je kelder: prijzen, waar en wanneer je kocht, notities, beoordelingen, foto's van etiketten, je
andere flessen en plekken, en je huishouden. Etiketfoto's worden in gedeelde kasten niet gedeeld.

**Uitnodigen**

Alleen een eigenaar van de kast kan iemand uitnodigen, op exacte accountnaam of vriendcode; vrienden zijn is niet
nodig. Je ziet vóór het aannemen alleen de naam van de kast en wie je uitnodigt. Zeg je nee, dan kan dezelfde persoon
je een week lang niet opnieuw uitnodigen.

**Weggaan, verwijderd worden, je account verwijderen**

- Als je weggaat of wordt verwijderd, kun je de kast niet meer zien. Je flessen blijven van jou en blijven staan
  tot jij of een eigenaar ze eruit haalt; je kunt ze altijd vanuit je eigen kelder terugnemen. Open uitnodigingen van
  of voor jou in die kast vervallen. Je naam blijft in de geschiedenis van die kast staan zolang je account bestaat
  [tenzij de eigenaar anders besluit, zie beslissing 3].
- Als je je account verwijdert, blijft in de geschiedenis staan wát er met welke fles gebeurde en wanneer, maar niet
  meer wie: je naam en je account worden overal uit de geschiedenis gehaald en je wordt getoond als "een oud-lid".
  Was je de laatste eigenaar, dan wordt de kast gearchiveerd; ieder huishouden neemt zijn eigen flessen terug.
  Kopieën in back-ups verdwijnen na [7] dagen.

**Je gegevens inzien en meenemen**

De export van je gegevens (versie 2) bevat ook je gedeelde kasten: van welke kasten je lid bent of was, je flessen
die in een gedeelde kast staan, en de regels uit de geschiedenis waarin jij iets deed of over jouw fles of jou gaan,
uit de tijd dat je lid was. Gegevens van andere leden staan er niet in.

**Hoe lang**

[Bewaartermijnen volgens beslissing 2, bijvoorbeeld: de geschiedenis van een kast die [24] maanden gearchiveerd is,
wordt verwijderd; afgewezen en ingetrokken uitnodigingen na [30] dagen.]

**Grondslag**

[Volgens beslissing 1.]

## English

### Shared racks

A shared rack lets you use one real wine rack together with people outside your household, for example at the
office. Every bottle stays the bottle of the person who put it there.

**What the other members of the rack see**

- Your name and account name (`@name`), and whether you are an owner (manager) or a member.
- Which bottles stand in the rack, where, and whose they are.
- Of your bottles in the rack: producer, wine, vintage, colour, region, country and bottle size.
- The rack's history from the moment they joined: who put a bottle in, moved it or took it out, and when. What
  happened before someone became a member, that person does not see.
- When you or someone of your household opens, gives away or places at home a bottle from the rack, the members see
  that it happened and whose bottle it was. If it was someone of your household who is not a member of the rack, they
  do not see who.

**What stays private**

Everything else in your cellar: prices, where and when you bought, notes, ratings, label photos, your other bottles
and places, and your household. Label photos are not shared in shared racks.

**Invitations**

Only an owner of the rack can invite someone, by exact account name or friend code; you need not be friends. Before
accepting you see only the rack's name and who invited you. If you say no, the same person cannot invite you again
for a week.

**Leaving, being removed, deleting your account**

- When you leave or are removed, you can no longer see the rack. Your bottles stay yours and stay where they stand
  until you or an owner takes them out; you can always take them back from your own cellar. Open invitations from or
  to you in that rack are cancelled. Your name stays in that rack's history for as long as your account exists
  [unless the owner decides otherwise, see decision 3].
- When you delete your account, the history keeps what happened to which bottle and when, but no longer who: your
  name and account are removed from all of it and you are shown as "a former member". If you were the last owner,
  the rack is archived; each household takes its own bottles home. Copies in backups are gone after [7] days.

**Seeing and taking your data**

Your data export (version 2) includes your shared racks: which racks you are or were a member of, your bottles that
stand in a shared rack, and the history lines in which you did something or that are about your bottle or about
you, from the time you were a member. Other members' data is not in it.

**How long**

[Retention periods per decision 2, for example: the history of a rack archived for [24] months is deleted; declined
and cancelled invitations after [30] days.]

**Legal basis**

[Per decision 1.]

## Decisions for the owner (questions, not legal advice)

1. **Legal basis.** Is showing the rack and its bottles to the members the performance of the service the user asked
   for (art. 6(1)(b))? Is keeping and showing the history of who handled whose bottle a legitimate interest of the
   members (art. 6(1)(f)), and does it pass the balancing test, also after someone leaves?
2. **Retention.** Does CELLR have any obligation to keep this data (we know of none)? Which periods: the proposal in
   ADR-010 §15 (archived racks 24 months, old lines 36 months, declined and cancelled invitations 30 days, rows of
   people who left 12 months)? A purge, once decided, is a new migration.
3. **Erasure on leaving.** Should a person's name be anonymised in a rack's history when they leave or are removed,
   while their account stays? Trade-off: data minimisation and the person's expectation, against the remaining
   members' record of who handled their bottles. Today: only on account deletion.
4. **DPIA.** Is a data protection impact assessment needed for a feature that records, between private persons, who
   handled whose bottles and when?
5. **Roles.** For a rack shared between private persons (an office rack among colleagues): is CELLR the only
   controller of this data, or are the members (jointly) responsible for what they record about each other? Does the
   household exemption apply among the members?
6. **Requests.** How are access and erasure requests that go beyond the export and account deletion handled, and by
   whom (an operator can read the database; the append-only history cannot be edited for a living account)?
7. **Publication.** When is this text published, and where; must it be accepted before someone creates or joins a
   shared rack?
