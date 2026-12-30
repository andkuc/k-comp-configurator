// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A project of somebody else (#211): a script in every text of it never runs, whether it comes as a file or as a share link. A file
// that is no project, a wrong one, or one for a board nobody knows (#244) is refused with a reason, and so is a draft that got damaged.
// What the board of a file does not take is left out, and the message says so (#207, #224).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAppCode } from '../../app-code.mjs';
import { expectSame } from '../expect.mjs';

/** Leaves an attribute or an element and then fails to load a picture, which would run the script. */
const scriptFrom = (field) => ` '"></textarea></title></script><img src="data:," onerror="(window.ranFrom ??= []).push('${field}')">`;

/** A design that uses every field of the format; one copy has a script in every text, one a script where an angle should be, two are for another board. */
async function makeProjects() {
  const app = await openAppCode(process.cwd());
  try {
    const { fullProject } = await app.load('/src/__tests__/helpers/full-project.ts');
    const { withTexts } = await app.load('/src/__tests__/helpers/evil-project.ts');
    const { encodeDocumentToHashPayload } = await app.load('/src/core/document.ts');
    const project = await fullProject();
    const evil = withTexts(project, scriptFrom);
    const wrong = structuredClone(project);
    wrong.nodes[0].shield.parts[0].rotationDeg = scriptFrom('rotationDeg');
    const [node] = project.nodes;
    const forBoard = (boardId) => ({ ...project, nodes: [{ ...node, boardId, circuit: null, shield: null }] });
    return { evil, wrong, otherBoard: forBoard('tinyarcbuddy'), unknownBoard: forBoard('board-x'), link: await encodeDocumentToHashPayload(evil) };
  } finally {
    await app.close();
  }
}

export default {
  id: 'foreign-project',
  async run({ open, step }) {
    const folder = mkdtempSync(join(tmpdir(), 'kcomp-foreign-'));
    try {
      const { evil, wrong, otherBoard, unknownBoard, link } = await makeProjects();
      const fileWith = (name, text) => {
        const file = join(folder, name);
        writeFileSync(file, text);
        return file;
      };
      const app = await open();
      const { user } = app;
      const expectNothingRan = async () => assert.deepEqual(await app.page.call(() => window.ranFrom ?? []), []);
      const lookAround = async () => {
        await app.selectModule('bmp280');
        await user.click(await app.part());
        for (const sheet of ['#btnProjectCharter', '#btnPrintStop']) {
          await app.choose('#btnProjectMenu', sheet);
          await user.click('#btnClosePrintModal');
        }
        for (const workspace of ['program', 'device', 'shield', 'hardware']) await app.openWorkspace(workspace);
        await expectNothingRan();
      };

      await step('a file with a script in every text opens, and none of them runs', async () => {
        await app.openFile(fileWith('station.kcomp.json', JSON.stringify(evil)));
        assert.equal((await app.project()).name, evil.name.trim());
        await lookAround();
      });

      await step('a file with a script where a number should be is refused, and the project stays', async () => {
        const before = await app.project();
        await app.openFile(fileWith('wrong.kcomp.json', JSON.stringify(wrong)));
        assert.match(await app.message(), /wrong\.kcomp\.json was not opened.*nodes\[0\]\.shield\.parts\[0\]\.rotationDeg.*a number/);
        app.expectReported(/FormatError/);
        expectSame(await app.project(), before);
      });

      await step('so is a file that is no project at all', async () => {
        for (const [text, reason] of [['hello', /no valid JSON/], ['{"a":1}', /no project of this configurator/]]) {
          await app.openFile(fileWith('notes.json', text));
          assert.match(await app.message(), reason);
          app.expectReported(/SyntaxError|FormatError/);
        }
      });

      await step('so is a file for a board nobody knows, and the project stays', async () => {
        const before = await app.project();
        await app.openFile(fileWith('x.kcomp.json', JSON.stringify(unknownBoard)));
        assert.match(await app.message(), /^x\.kcomp\.json was not opened\. This version does not know the board board-x\.$/);
        app.expectReported(/UnknownBoardError/);
        expectSame(await app.project(), before);
      });

      await step('a file with modules its board does not take opens without them, and says both in one message', async () => {
        const visitor = await open();
        await visitor.openFile(fileWith('buddy.kcomp.json', JSON.stringify(otherBoard)));
        assert.match(await visitor.message(), /^Loaded project: buddy\.kcomp\.json\nTiny Arc Buddy takes no external modules\. Left out: .+/);
        const { boardId, modules } = await visitor.design();
        assert.deepEqual([boardId, modules], ['tinyarcbuddy', []]);
        visitor.close();
      });

      await step('the same project as a share link', async () => {
        const visitor = await open();
        await visitor.visitShareLink(link);
        assert.equal((await visitor.project()).name, evil.name.trim());
        assert.deepEqual(await visitor.page.call(() => window.ranFrom ?? []), []);
        visitor.close();
      });

      await step('a draft that got damaged: the app starts empty, says so and leaves it alone until there is a design to save', async () => {
        await app.reload({ draft: JSON.stringify(wrong) });
        assert.match(await app.message(), /last session was not restored.*rotationDeg/);
        app.expectReported(/auto-save draft/);
        await expectNothingRan();
        assert.equal(await app.count('#componentsLayer .comp-card-svg'), 0);
        expectSame(await app.project(), wrong);
        // The Shield puts headers and holes into the project, but nobody has worked on it (#245)
        await app.openWorkspace('shield');
        expectSame(await app.project(), wrong);
        await app.openWorkspace('hardware');
        await app.addModule('bmp280');
        assert.equal((await app.design()).modules.length, 1);
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
};
