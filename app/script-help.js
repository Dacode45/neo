'use strict';

/* ================================================================== */
/*  HOW TO TYPE A SCRIPT                                               */
/*  The help page for a script's lines: what you type, how it looks on */
/*  the page, what it does, and the usual mistake with what the check  */
/*  says about it. It opens over the page and leaves the caret and the */
/*  scroll where they were.                                            */
/*                                                                    */
/*  Nothing here says what a line is. Every example goes through       */
/*  app/script-lines.js as it's drawn, so the colors, the underlines   */
/*  and the check's words are the editor's own, and                    */
/*  scripts/script-help.test.js runs them all and wants every reserved */
/*  word and every mark of the check explained.                        */
/*                                                                    */
/*  The text is English only for now (the buttons are translated).     */
/* ================================================================== */

// An example is Fountain text, the way a script is pasted. `typed` is for
// what comes out differently at the keyboard: [element, text] for each line.
//   examples: [{ script, note }]
//   mistakes: [{ script | typed, finds: [codes], reads: the kinds, note }]
//             finds is empty where the check says nothing
//   blank:    lines to fill in, for the script itself; pick is the words to
//             write over first. (No example sentence ever goes in this way.)
const SCRIPT_HELP = [
  { group: 'The page', parts: [
    { id: 'place', title: 'Place', glance: 'INT. LAMP ROOM - NIGHT',
      what: 'Opens a scene: inside (`INT.`) or outside (`EXT.`), then the place, a dash and the time. Small letters are fine. NEO sets the line in capitals.',
      does: 'Tells the game and the storyboard where and when everything under it happens. The Scenes list in the left panel is made of these lines. A new place starts with no shot, so give it one.',
      examples: [
        { script: 'INT. LAMP ROOM - NIGHT' },
        { script: 'EXT. LIGHTHOUSE DOCK - DAWN' },
        { script: 'INT./EXT. ROWBOAT - CONTINUOUS', note: 'Both at once, like a car or a boat. `I/E` means the same.' },
        { script: 'EST. THE ISLAND - DAY', note: 'A view of the whole place, before you go in.' }
      ],
      mistakes: [{ typed: [['character', 'LAMP ROOM - NIGHT'], ['dialogue', 'June lights the stove.']], finds: [], reads: ['speaker', 'speech'], note: 'Without INT. or EXT. it looks like a name, so the next line is spoken. Put `INT.` in front.' }],
      blank: { script: 'INT. PLACE - DAY', pick: 'PLACE' } },
    { id: 'direction', title: 'Stage direction', glance: 'She sets the lamp down.',
      what: 'What people do, what’s in the room, what changes. No mark at all. Any line that isn’t something else is a stage direction, typos included.',
      does: 'The game and the storyboard tie it to the spoken line it stands beside. The player doesn’t read it.',
      examples: [
        { script: 'June sets the lamp down. Rain runs off her sleeves.' },
        { script: 'She waits. Nothing.\n\nThen three knocks, slow.', note: 'Press Return for a new one. Short ones are easier to place.' }
      ],
      mistakes: [{ script: 'Menu', finds: ['not-closed'], note: 'One reserved word alone on a line is the game’s. Write a whole sentence, or put a `!` in front: `!Menu`' }] },
    { id: 'speech', title: 'Name and spoken line', glance: 'JUNE ⏎ You’re late.',
      what: 'Type the name in capitals and press Return. What you type next is said out loud, whatever it is. Return again goes back to stage directions.',
      does: 'The game plays the line in that person’s voice. In the storyboard it’s heard under the shot above it.',
      examples: [
        { script: 'JUNE\nYou’re late.' },
        { script: 'JUNE\nYou’re late.\n\nOTTO\nThe tide was late. I was on time.', note: 'After a speech, type the next name on the new line. Or press Return there: it becomes a name, with the other person’s in gray, and Return again takes it.' }
      ],
      mistakes: [
        { script: 'June\n\nYou’re late.', finds: [], reads: ['direction', 'direction'], note: 'A name in small letters is a stage direction, and so is what comes after it.' },
        { typed: [['character', 'JUNE'], ['dialogue', 'You’re late.'], ['character', 'JUNE'], ['dialogue', 'Well?'], ['character', 'JUEN'], ['dialogue', 'Say something.']], finds: ['speaker-like'], note: 'A name that’s there only once and looks like another one.' }
      ],
      blank: { script: 'NAME\nWhat they say.', pick: 'NAME' } },
    { id: 'voice', title: 'Heard but not seen', glance: 'OTTO (O.S.)',
      what: 'After the name, in brackets. `(O.S.)` is off screen: close by, but not in the picture. `(V.O.)` is voice over: a phone, a letter, a thought.',
      does: 'The game still plays the line. The storyboard knows not to look for that person in the frame.',
      examples: [
        { script: 'OTTO (O.S.)\nDon’t come up yet.' },
        { script: 'JUNE (V.O.)\nDear Otto. By the time this reaches you, the lamp will be out.' }
      ],
      mistakes: [{ script: 'OTTO O.S.\n\nDon’t come up yet.', finds: [], reads: ['direction', 'direction'], note: 'Without the brackets it isn’t a name any more.' }],
      blank: { script: 'NAME (O.S.)\nWhat they say.', pick: 'NAME' } },
    { id: 'aside', title: 'How it’s said', glance: '(whispering)',
      what: 'In brackets, on a line of its own, under the name or between two parts of a speech. Type the `(` at the start of the line and NEO does the rest.',
      does: 'A note for the voice and the face. Nobody says it.',
      examples: [
        { script: 'JUNE\n(whispering)\nKeep the light off.' },
        { script: 'JUNE\nIt’s nothing.\n(beat)\nIt’s probably nothing.', note: '`(beat)` is a short pause.' }
      ],
      mistakes: [{ script: '(whispering)', finds: [], reads: ['direction'], note: 'With no speech above it, it’s a stage direction.' }],
      blank: { script: 'NAME\n(how it’s said)\nWhat they say.', pick: 'NAME' } },
    { id: 'together', title: 'Two people at once', glance: 'OTTO ^',
      what: 'Type both speeches, one under the other. Then tap **At once**, the button beside the second one. They move side by side, and the second name gets a `^`. You can also type the `^` yourself, after the name. To put them back one after the other, tap **Take turns** or delete the `^`.',
      does: 'Both voices start together and run over each other. Without it, the second one waits until the first has finished.',
      examples: [
        { script: 'JUNE\nThe light’s gone out.\n\nOTTO ^\nWho’s on the stairs?' },
        { script: 'JUNE\n(into the phone)\nNo, he’s here. He’s wet through, he won’t sit down, and he keeps looking at the door.\n\nOTTO (O.S.) ^\n(to himself)\nLeft at the buoy. Left again.', note: 'Brackets work as they always do. Neither speech has to be as long as the other.' },
        { script: 'OTTO\nIt was never\n/ the coat, dripping\nlocked.\n\nJUNE ^\nYou had the key.', note: 'A cut in the middle of one of them.' }
      ],
      mistakes: [
        { script: 'JUNE\nWho’s there?\n\nShe lifts the lamp.\n\nOTTO ^\nOnly me.', finds: ['no-pair'], note: 'Something stands between the two. Put the stage direction above both speeches, or below them.' },
        { script: 'JUNE\nGo.\n\nOTTO ^\nStay.\n\nJUNE ^\nGo now.', finds: ['third-voice'], note: 'Two speeches at a time. For a crowd, write one speech and give it a name like `EVERYONE`.' }
      ],
      blank: { script: 'FIRST NAME\nWhat they say.\n\nSECOND NAME ^\nWhat they say.', pick: 'FIRST NAME' } },
    { id: 'shot', title: 'Shot', glance: '/ close on her hands',
      what: 'What the camera sees. Start the line with a slash, then use your own words. It gets a color of its own and a bar in the margin.',
      does: 'Each shot is one frame of the storyboard and one camera in the game. It holds until the next shot, so every line under it is seen from there. A new place or label starts without one.',
      examples: [
        { script: '/ close on her hands\n\nShe turns the key over.\n\nJUNE\nIt isn’t ours.' },
        { script: '/ from behind Otto, June small in the doorway' },
        { script: '/ wide, the whole dock\n\nRain.\n\n/ the rope, slack', note: 'Two shots. The rain belongs to the first one.' }
      ],
      mistakes: [
        { script: '/', finds: ['empty-shot'], note: 'A slash with nothing after it.' },
        { script: 'Close on her hands', finds: [], reads: ['direction'], note: 'No slash and small letters: a stage direction.' }
      ],
      blank: { script: '/ what the camera sees', pick: 'what the camera sees' } },
    { id: 'cut', title: 'A cut in the middle of a speech', glance: '/ inside a speech',
      what: 'Put the cursor where the picture should change, press Return, and type the shot. The words after it stay in the same speech.',
      does: 'The voice goes on while the picture changes, at exactly that word.',
      examples: [
        { script: 'OTTO\nDon’t touch it\n/ the lantern, swinging\nuntil I’m down there.' },
        { script: 'JUNE\nThere’s a coat\n/ the coat, folded\nand a pair of shoes\n/ the shoes, wet\nand nobody.', note: 'As many as you like.' }
      ],
      mistakes: [{ script: 'OTTO\nDon’t touch it / the lantern\nuntil I’m down there.', finds: [], reads: ['speaker', 'speech'], note: 'In the middle of a line the slash is only a slash, and Otto says it. The shot needs its own line.' }] },
    { id: 'camera', title: 'Camera words', glance: 'CLOSE ON THE KEY',
      what: 'The usual words for a shot. In capitals they make one without the slash. After a slash you can write them any way you like.',
      does: 'The same as any shot. The word says how close the camera is, or whose eyes it is.',
      examples: [
        { script: 'CLOSE ON THE KEY' },
        { script: '/ over the shoulder, Otto looking past her' },
        { script: 'JUNE’S POV' }
      ],
      table: [
        ['ESTABLISHING SHOT', 'The whole place, from outside'],
        ['WIDE SHOT', 'The whole room or landscape, people small. Also WIDE ON and WIDE ANGLE'],
        ['AERIAL SHOT', 'From above'],
        ['MEDIUM SHOT', 'From the waist up'],
        ['TWO SHOT', 'Two people in one picture'],
        ['OVER THE SHOULDER', 'Past one person at the other'],
        ['MEDIUM CLOSE', 'From the chest up'],
        ['CLOSE ON', 'A face or a thing fills the picture. Also CLOSE UP, CLOSE-UP and CLOSEUP'],
        ['EXTREME CLOSE', 'Only the eyes, or a fingertip. Also ECU'],
        ['INSERT', 'A thing by itself: a key, a letter, a clock'],
        ['POV', 'What someone sees. Also with a name in front: JUNE’S POV'],
        ['ANGLE ON', 'The same scene, looking at something else. Also NEW ANGLE'],
        ['REVERSE ANGLE', 'From the other side'],
        ['TRACKING SHOT', 'The camera moves along'],
        ['BACK TO SCENE', 'After an INSERT or a POV, the picture from before']
      ],
      mistakes: [{ typed: [['character', 'THE KEY'], ['dialogue', 'June picks it up.']], finds: [], reads: ['speaker', 'speech'], note: 'Capitals without a camera word look like a name. Use a slash: `/ the key`' }] },
    { id: 'sound', title: 'Sound and music', glance: 'A bell rings twice, far off.',
      what: 'Plain words, like any stage direction. Say what is heard and how: near, far, sudden, under the voices.',
      does: 'Whoever builds the scene puts the sound where the line stands. When you know the exact Ren’Py command, write it after a `$` and the game runs that.',
      examples: [
        { script: 'A bell rings twice, far off.' },
        { script: 'Music: a slow waltz, very quiet, as if from another house.\n\nJUNE\nDo you hear that?\n\nThe music stops.' },
        { script: '$ play music waltz fadein 2.0 volume 0.6', note: 'The exact command. The name after `music` is a sound the game already has.' }
      ],
      mistakes: [{ typed: [['character', 'THUNDER'], ['action', 'June looks up.']], finds: ['nobody-speaks'], note: 'One word in capitals looks like a name. Write `Thunder.` with small letters and a full stop.' }] },
    { id: 'transition', title: 'Transition', glance: 'CUT TO:',
      what: 'How one scene turns into the next. In capitals with `TO:` at the end, or one of the fades. It moves to the right by itself.',
      does: 'The game and the storyboard change the picture that way. A plain cut is what happens anyway, so you only need it when it matters.',
      examples: [
        { script: 'DISSOLVE TO:' },
        { script: 'FADE TO BLACK.' },
        { script: 'RIPPLE TO:', note: 'Your own word works too, in capitals and ending in `TO:`' }
      ],
      table: [
        ['CUT TO:', 'Straight to the next picture'],
        ['SMASH CUT TO:', 'Sudden, in the middle of something'],
        ['HARD CUT TO:', 'Sudden, with the sound cut too'],
        ['MATCH CUT TO:', 'To something with the same shape or movement'],
        ['JUMP CUT TO:', 'The same picture, a little later'],
        ['TIME CUT:', 'The same place, later'],
        ['DISSOLVE TO:', 'One picture melts into the next'],
        ['INTERCUT WITH:', 'Back and forth between two places'],
        ['FADE OUT.', 'The picture goes dark'],
        ['FADE TO BLACK.', 'The same, and it stays dark']
      ],
      mistakes: [{ typed: [['character', 'CUT TO BLACK'], ['action', 'Silence.']], finds: ['nobody-speaks'], note: 'It has no `TO:` at the end, so it looks like a name. Write `FADE TO BLACK.` or `CUT TO:`' }] },
    { id: 'screen', title: 'Words on the screen', glance: 'SUPER: Four days later',
      what: 'What the player reads. `SUPER:` is text over the picture, or a letter or a paper. `TITLE CARD:` is text on black. `CHYRON:` is a line at the bottom, like on the news.',
      does: 'The game shows exactly these words. A `|` starts a new paragraph in them.',
      examples: [
        { script: 'SUPER: Four days later' },
        { script: 'TITLE CARD: THE LAMP' },
        { script: 'CHYRON: STORM WARNING FOR THE NORTH COAST' },
        { script: 'SUPER: Dear June,|The boat leaves at six. Bring the key.|O.', note: 'A letter in three paragraphs.' }
      ],
      mistakes: [{ script: 'Four days later', finds: [], reads: ['direction'], note: 'Without `SUPER:` it’s a stage direction, and the player never reads it.' }],
      blank: { script: 'SUPER: What the player reads', pick: 'What the player reads' } },
    { id: 'sequence', title: 'Montage, flashback and the like', glance: 'MONTAGE - THE WINTER',
      what: 'A line in capitals that says the next part works differently. Close it with `END` and the same word.',
      does: 'A stage direction the storyboard can’t miss. Use a slash line for each picture in it.',
      examples: [
        { script: 'MONTAGE - THE WINTER\n\n/ snow on the dock\n\n/ June painting the door, blue\n\n/ the lamp, lit, every night\n\nEND MONTAGE' },
        { script: 'FLASHBACK - THE SAME KITCHEN, YEARS AGO\n\nA smaller June on a chair, reaching for the shelf.\n\nEND FLASHBACK' }
      ],
      table: [
        ['MONTAGE', 'Short pictures that make time pass. Also SERIES OF SHOTS'],
        ['INTERCUT', 'Two scenes at once, back and forth, like a phone call'],
        ['FLASHBACK', 'Something from before'],
        ['DREAM SEQUENCE', 'Something that isn’t real'],
        ['FREEZE FRAME', 'The picture stops'],
        ['SPLIT SCREEN', 'Two pictures side by side']
      ],
      mistakes: [{ typed: [['character', 'YEARS AGO'], ['dialogue', 'A smaller June on a chair.']], finds: [], reads: ['speaker', 'speech'], note: 'Capitals without one of these words look like a name.' }] },
    { id: 'emphasis', title: 'Italics and bold', glance: '*now*',
      what: 'Stars around the words: one for italics, two for bold. The stars go away when you close them.',
      does: 'In a speech it’s the word that’s leaned on. On the screen it’s set that way.',
      examples: [
        { script: 'JUNE\nI said *now*, Otto.' },
        { script: 'OTTO\nThere is **one** key. One.' }
      ],
      mistakes: [{ script: 'JUNE\nI said *now, Otto.', finds: [], reads: ['speaker', 'speech'], note: 'One star with no partner stays a star.' }] },
    { id: 'notes', title: 'Notes to yourself', glance: 'The Notes tab',
      what: 'A script has no comment line, so a note typed on the page counts as a stage direction. Keep notes on the Notes tab. With a keyboard, ⇧⌘X leaves a flag at the cursor and opens a small note for it.',
      does: 'Flags and the Notes tab never reach the game or the storyboard.',
      examples: [],
      mistakes: [{ script: 'TODO: ask about the tide', finds: [], reads: ['direction'], note: 'NEO can’t know this isn’t for the scene. The storyboard would try to show it.' }] }
  ] },
  { group: 'A story that branches', parts: [
    { id: 'label', title: 'Label', glance: 'label dock_1',
      what: 'A name for a place in the story, so you can come back to it. The word `label`, then the name: one word, with `_` for spaces. Every name is used once.',
      does: 'The game can jump here. It stands above the `INT.` or `EXT.` line. A label also closes whatever was still open above it, and starts without a shot.',
      examples: [
        { script: 'label dock_1\n\nEXT. LIGHTHOUSE DOCK - NIGHT' },
        { script: 'Label lamp_room_2', note: 'The iPad writes a capital by itself. That’s fine in every one of these words.' }
      ],
      mistakes: [
        { script: 'label lamp room 2', finds: ['name-shape'], note: 'Spaces in the name.' },
        { script: 'label dock_1\n\nRain.\n\nlabel dock_1\n\nMore rain.', finds: ['label-twice'], note: 'The game wouldn’t know which one you mean.' }
      ] },
    { id: 'jump', title: 'Jump', glance: 'jump dock_2',
      what: 'The word `jump`, then the name of a label.',
      does: 'The story goes on at that label and doesn’t come back. Lines after a jump are never reached.',
      examples: [
        { script: 'label dock_1\n\nJune runs for the stairs.\n\njump dock_2\n\nlabel dock_2\n\nINT. STAIRS - NIGHT' }
      ],
      mistakes: [
        { script: 'label dock_1\n\njump dock_3\n\nlabel dock_2\n\nRain.', finds: ['no-label'], note: 'There’s a label `dock_1` and a label `dock_2`, but no `dock_3`.' },
        { script: 'label dock_1\n\njump dock_2\n\nJune runs for the stairs.\n\nlabel dock_2\n\nRain.', finds: ['never-reached'], note: 'The story has already left. Put the line above the jump.' },
        { typed: [['action', 'label dock_1'], ['character', 'JUNE'], ['dialogue', 'jump dock_2'], ['action', 'label dock_2'], ['action', 'Rain.']], finds: ['spoken-word'], note: 'Under a name everything is spoken, so June says it. Press Return on the empty line first, or take the fix.' }
      ] },
    { id: 'menu', title: 'Menu and choices', glance: 'menu … end',
      what: 'The word `menu` on its own line. Then each choice in quotes, with what happens under it. Then `end`. There’s no indenting.',
      does: 'The game stops and shows the choices. The player picks one, and only the lines under that one happen. After `end`, the story goes on for everyone.',
      examples: [
        { script: 'menu\n\n"Open the door."\n\nCold air. Nobody there.\n\n"Leave it shut."\n\nThe knocking stops.\n\nend\n\nJUNE\nDid you hear that too?', note: 'June’s last line comes after both.' },
        { script: 'menu\n\n"Go down to the dock."\n\njump dock_1\n\n"Stay by the lamp."\n\njump lamp_room_1\n\nend', note: 'Each choice can lead to a scene of its own.' },
        { script: 'menu THE LAMP ROOM, 2140\n\n"Light it."\n\nThe room turns gold.\n\nend', note: 'A menu can carry a title and the time on the clock.' }
      ],
      mistakes: [
        { script: 'menu\n\n"Open the door."\n\nCold air.', finds: ['not-closed'], note: 'Every `menu` needs its own `end`.' },
        { script: 'menu\n\nOpen the door.\n\nend', finds: ['empty-menu'], note: 'Without quotes it’s a stage direction, so the menu is empty.' },
        { script: '"Open the door." (brave)\n\nCold air.', finds: ['no-menu'], note: 'The word `menu` is missing above it.' },
        { script: 'menu\n\n"Open the door."\n\n"Leave it shut."\n\nThe knocking stops.\n\nend', finds: ['empty-choice'], note: 'This one is only a reminder, with a small … in the margin. A choice may do nothing.' }
      ],
      blank: { script: 'menu\n\n"First choice"\n\n…\n\n"Second choice"\n\n…\n\nend', pick: 'First choice' } },
    { id: 'kind', title: 'What kind of choice it is', glance: '"Wait for him." (careful)',
      what: 'One word in brackets after the choice. The words are yours. Use the same few all through.',
      does: 'The game counts kinds, and what one costs stays in the game. A choice with a kind is spoken by your character as it’s picked. Put a speech right under it and that’s said instead.',
      examples: [
        { script: 'menu\n\n"Climb in." (brave)\n\nThe boat tips. She holds on.\n\n"Wait for him." (careful)\n\nJUNE\nI’ll wait. Not long, though.\n\nend' }
      ],
      mistakes: [{ script: 'menu\n\n"Wait." (careful)\n\nShe waits.\n\n"Listen." (careful)\n\nThe tide.\n\n"Hide." (carefull)\n\nShe hides.\n\nend', finds: ['sort-like'], note: 'A kind that’s there only once and looks like another one. The game would count it by itself.' }] },
    { id: 'sometimes', title: 'A choice that’s only there sometimes', glance: '"Use the key." if has_key',
      what: 'After the choice, the word `if` and a flag. With `greyed` in the brackets the player can see it but can’t pick it.',
      does: 'The choice isn’t there at all until the flag is true. With `greyed` it’s there, but gray.',
      examples: [
        { script: '$ has_key = False\n\nmenu\n\n"Use the key." (brave) if has_key\n\nThe lock gives.\n\n"Knock."\n\nNobody answers.\n\nend' },
        { script: '$ has_key = False\n\nmenu\n\n"Use the key." (greyed) if has_key\n\nThe lock gives.\n\n"Knock."\n\nNobody answers.\n\nend', note: 'The player sees what they could have done.' },
        { script: 'menu\n\n"Call the coast guard." (careful, delay=2)\n\nA voice, far away.\n\nend', note: 'More settings for the game go in the same brackets, with commas.' }
      ],
      mistakes: [{ script: '$ has_key = True\n\nmenu\n\nif has_key\n\n"Use the key."\n\nThe lock gives.\n\nend\n\nend', finds: ['choice-in-if'], note: 'The `if` goes behind the choice, on the same line.' }] },
    { id: 'flag', title: 'Flags', glance: '$ has_key = True',
      what: 'A flag is something the game remembers. After a `$` you give it a name and a value. `True` and `False` take a capital.',
      does: 'It changes nothing on the screen. An `if` can ask about it later, scenes away.',
      examples: [
        { script: '$ has_key = True' },
        { script: '$ trust = 0\n\n$ trust += 1', note: 'A number, and one more. `-=` takes away.' },
        { script: '$ boat_name = "Marigold"', note: 'Words go in quotes.' },
        { script: '$ define storm_is_near()', note: 'For something the game works out by itself. It tells the check that the name exists.' }
      ],
      mistakes: [
        { script: 'has_key = True', finds: [], reads: ['direction'], note: 'Without the `$` it’s a stage direction, and the flag is never set.' },
        { script: '$40 on the table.', finds: [], reads: ['game'], note: 'A line that starts with `$` is always the game’s. Write `!$40 on the table.`' }
      ] },
    { id: 'if', title: 'If, elif, else', glance: 'if has_key … else … end',
      what: 'The word `if` and a flag, then what happens when it’s true. `elif` asks something else. `else` is for all the rest. Then `end`.',
      does: 'The game takes the first side that’s true and skips the others. The player never sees that there was a question.',
      examples: [
        { script: '$ has_key = True\n\nif has_key\n\nShe turns the key over in her palm.\n\nelse\n\nShe tries the handle. Locked.\n\nend' },
        { script: '$ trust = 3\n\nif trust >= 5\n\nOTTO\nI’ll tell you all of it.\n\nelif trust >= 2\n\nOTTO\nI’ll tell you some of it.\n\nelse\n\nOTTO\nGo home, June.\n\nend' },
        { script: '$ lamp_lit = False\n\nif not lamp_lit\n\nThe rocks can’t be seen.\n\nend', note: 'You don’t need an `else`.' }
      ],
      table: [
        ['has_key', 'It’s true'],
        ['not has_key', 'It isn’t'],
        ['has_key and lamp_lit', 'Both'],
        ['has_key or lamp_lit', 'At least one'],
        ['has_key and (lamp_lit or trust > 3)', 'Brackets go first'],
        ['trust == 3', 'Exactly 3. Two of them, because one = sets it'],
        ['trust != 3', 'Anything but 3'],
        ['trust >= 3', '3 or more. Also <=, > and <'],
        ['boat_name == "Marigold"', 'These words'],
        ['storm_is_near()', 'Something the game works out']
      ],
      mistakes: [
        { script: '$ has_key = True\n\nif has_key = True\n\nThe lock gives.', finds: ['not-a-condition'], note: 'One `=` sets a flag. To ask, use two, or only the name.' },
        { script: '$ has_key = True\n\nif has_kay\n\nThe lock gives.\n\nend', finds: ['no-flag'], note: 'The name has to be the same everywhere.' },
        { script: '$ has_key = True\n\nif has_key\n\nelse\n\nLocked.\n\nend', finds: ['empty-side'], note: 'Only a reminder, with a small … in the margin. The left panel lists these under Not written yet.' }
      ],
      blank: { script: 'if flag\n\n…\n\nelse\n\n…\n\nend', pick: 'flag' } },
    { id: 'end', title: 'End', glance: 'end',
      what: 'Closes the last `menu` or `if` that’s still open. One inside another needs two.',
      does: 'What comes after it happens for everyone again. An `else` or another choice doesn’t need an `end` before it.',
      examples: [
        { script: '$ has_key = True\n\nmenu\n\n"Try the door."\n\nif has_key\n\nIt opens.\n\nelse\n\nIt doesn’t.\n\nend\n\n"Go back down."\n\nThe stairs, again.\n\nend', note: 'The first `end` closes the `if`, the second closes the `menu`.' }
      ],
      mistakes: [{ script: 'menu\n\n"Go back down."\n\nThe stairs.\n\nend\n\nend', finds: ['nothing-open'], note: 'One `end` too many.' }] },
    { id: 'call', title: 'Call and return', glance: 'call storm',
      what: '`call` goes to a label, like `jump`, but comes back. `return` is where it comes back from.',
      does: 'For a piece you use more than once. A call can also open something that lives in the game, like a map. A `return` with no `call` before it ends the story.',
      examples: [
        { script: 'label dock_1\n\ncall storm\n\nJUNE\nIt’s passing.\n\njump dock_2\n\nlabel storm\n\nThunder, and every window at once.\n\nreturn\n\nlabel dock_2\n\nEXT. DOCK - DAWN', note: 'The storm, then June’s line.' },
        { script: 'call tide_map("NORTH SIDE", 3)', note: 'Something the game shows. What’s in the brackets is for the game.' },
        { script: 'FADE OUT.\n\nreturn', note: 'The end of the story.' }
      ],
      mistakes: [{ script: 'The end', finds: [], reads: ['direction'], note: 'A stage direction. The story ends at `return`.' }] },
    { id: 'plain', title: 'Keep it a stage direction', glance: '!Return',
      what: 'A `!` at the start of a line. Whatever comes after it is a stage direction.',
      does: 'For the rare line that looks like one of the reserved words. The `!` itself isn’t part of it.',
      examples: [
        { script: '!If only' },
        { script: '!$40 on the table, and a note.' }
      ],
      mistakes: [{ script: '$ has_key = True\n\nIf only\n\nShe had asked.\n\nend', finds: ['no-flag'], note: '`if` and one word asks about a flag. The fix puts the `!` in front.' }] }
  ] },
  { group: 'All of it together', parts: [
    { id: 'scene', title: 'A whole scene', glance: 'label … return',
      what: 'Two labels, one choice, one flag, five shots and an ending. Read the left side as you’d type it, one line at a time.',
      does: 'The flag is set in the first scene and asked about in the second. That’s how a choice matters later.',
      examples: [
        { script: 'label dock_1\n\nEXT. LIGHTHOUSE DOCK - NIGHT\n\n/ wide, the lamp turning over black water\n\nRain. A rope creaks against the posts.\n\nJUNE\n(calling up)\nOtto! The boat’s back.\n\n/ close on the boat\n\nIt’s empty. A lantern still burns in it.\n\nOTTO (O.S.)\nDon’t touch it\n/ the lantern, swinging\nuntil I’m down there.\n\n$ has_key = False\n\nmenu\n\n"Climb in and take the lantern." (brave)\n\nShe steps down into the boat. Something rolls under the seat.\n\nINSERT - A KEY\n\n$ has_key = True\n\n"Wait for Otto." (careful)\n\nJUNE\nThen *hurry*.\n\nend\n\nDISSOLVE TO:\n\njump lamp_room_1\n\nlabel lamp_room_1\n\nINT. LAMP ROOM - LATER\n\n/ over Otto’s shoulder, June by the stove\n\nif has_key\n\nJune turns the key over in her palm.\n\nOTTO\nWhere did you get that?\n\nelse\n\nOTTO\nYou did well to wait.\n\nend\n\nA bell rings twice, far off.\n\nSUPER: Nobody came for the boat.\n\nFADE OUT.\n\nreturn' }
      ],
      mistakes: [] }
  ] }
];

// Typed or pasted from somewhere else: Fountain's own marks, which mean
// something only when a script comes in by paste or import. [what, becomes
// (element: text, or nothing), what it's for]
const SCRIPT_HELP_PASTED = [
  ['.THE ATTIC', ['heading', 'THE ATTIC'], 'A place, without INT. or EXT.'],
  ['@Mcduff\nHere.', ['character', 'Mcduff'], 'A name with small letters'],
  ['> SLOWLY, THE SEA', ['transition', 'SLOWLY, THE SEA'], 'A transition of any kind'],
  ['> THE END <', ['action', 'THE END'], 'Centered in Fountain, a stage direction here'],
  ['[[ask about the tide]]', null, 'A note. Left out'],
  ['/* the old ending */', null, 'Cut text. Left out'],
  ['# Act One', null, 'A section. Left out'],
  ['= June finds the boat.', null, 'A summary. Left out'],
  ['===', null, 'A new page starts here']
];

const scriptHelpParts = () => SCRIPT_HELP.flatMap((g) => g.parts);
// the part that explains a mark of the check
const scriptHelpFor = (code) => (scriptHelpParts().find((x) => x.mistakes.some((m) => m.finds.includes(code))) || {}).id;

// ---- the page ----
const scriptHelpLines = (x) => (x.typed ? x.typed.map(([type, text]) => ({ type, text })) : spFromFountain(x.script));
const scriptHelpBare = (lines) => lines.map((l) => ({ type: l.type, text: spRunsFromFountain(l.text).map((r) => r.text).join('') }));
const SCRIPT_HELP_KINDS = { direction: 'a stage direction', speaker: 'a name', speech: 'spoken words', game: 'a line for the game' };

// What's typed, one line to a row, as the keys go in
function scriptHelpTyped(lines) {
  const box = document.createElement('div');
  box.className = 'sh-typed';
  for (const l of lines) {
    const row = document.createElement('p');
    row.textContent = l.text;
    box.appendChild(row);
  }
  return box;
}
// How it looks in the script, in the editor's own classes and colors
function scriptHelpPage(lines, bad = []) {
  const box = document.createElement('div');
  box.className = 'script-body sp-narrow sh-page';
  const bare = scriptHelpBare(lines);
  const is = scriptRead(bare);
  lines.forEach((l, i) => {
    const p = document.createElement('p');
    p.innerHTML = spRunsFromFountain(l.text).map((r) => runHtml(r)).join('');
    spSetClass(p, l.type);
    if (l.type === 'action' && !['empty', 'direction', 'heading', 'shot'].includes(is[i].kind)) p.setAttribute('data-line', is[i].kind);
    if (bad.includes(i)) p.setAttribute('data-check', '');
    // (from the end, so the places of the earlier ones still hold)
    for (const [from, to, what] of scriptTokens(p.textContent, is[i]).sort((a, b) => b[0] - a[0])) {
      const a = pointAt(p, from);
      const b = pointAt(p, to);
      const r = document.createRange();
      r.setStart(a.node, a.offset);
      r.setEnd(b.node, b.offset);
      const s = document.createElement('span');
      s.className = 'sh-' + what;
      s.appendChild(r.extractContents());
      r.insertNode(s);
    }
    box.appendChild(p);
  });
  return box;
}

const scriptHelpEl = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  // (`words to type` stand out, and **a button's name**)
  if (text !== undefined) {
    String(text).split(/(`[^`]*`|\*\*[^*]+\*\*)/).forEach((x) => {
      const mark = /^`/.test(x) ? 'code' : /^\*\*/.test(x) ? 'b' : '';
      if (!mark) { el.append(x); return; }
      const c = document.createElement(mark);
      c.textContent = mark === 'b' ? x.slice(2, -2) : x.slice(1, -1);
      el.append(c);
    });
  }
  return el;
};
function scriptHelpPair(x, bad) {
  const lines = scriptHelpLines(x);
  const pair = scriptHelpEl('div', 'sh-pair');
  for (const [name, box] of [[t('You type'), scriptHelpTyped(lines)], [t('On the page'), scriptHelpPage(lines, bad)]]) {
    const side = scriptHelpEl('div', 'sh-side');
    side.append(scriptHelpEl('div', 'sh-side-name', name), box);
    pair.appendChild(side);
  }
  return pair;
}
async function scriptHelpCopy(script, button) {
  let ok = true;
  try { await navigator.clipboard.writeText(script + '\n'); } catch {
    const box = scriptHelpEl('textarea');
    box.value = script + '\n';
    button.after(box);
    box.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    box.remove();
    button.focus({ preventScroll: true });
  }
  button.textContent = ok ? t('Copied') : t('Copying was blocked');
  setTimeout(() => { button.textContent = t('Copy'); }, 1800);
}
function scriptHelpPart(x, insert) {
  const el = scriptHelpEl('section', 'sh-part');
  el.id = 'sh-' + x.id;
  el.tabIndex = -1;
  el.append(scriptHelpEl('h3', '', x.title), scriptHelpEl('p', '', x.what));
  const does = scriptHelpEl('p', 'sh-does');
  does.append(scriptHelpEl('b', '', t('What it does.') + ' '), scriptHelpEl('span', '', x.does));
  el.appendChild(does);
  for (const e of x.examples) {
    const box = scriptHelpEl('div', 'sh-example');
    if (e.note) box.appendChild(scriptHelpEl('p', 'sh-note', e.note));
    box.appendChild(scriptHelpPair(e));
    const copy = scriptHelpEl('button', 'sh-copy', t('Copy'));
    copy.onclick = () => scriptHelpCopy(e.script, copy);
    box.appendChild(copy);
    el.appendChild(box);
  }
  if (x.table) {
    const dl = scriptHelpEl('dl', 'sh-table');
    for (const [a, b] of x.table) dl.append(scriptHelpEl('dt', '', a), scriptHelpEl('dd', '', b));
    el.appendChild(dl);
  }
  if (x.blank && insert) {
    const b = scriptHelpEl('button', 'sh-insert', t('Put a blank one in my script'));
    b.onclick = () => insert(x.blank);
    el.appendChild(b);
  }
  if (x.mistakes.length) el.appendChild(scriptHelpEl('h4', '', t('Easy to get wrong')));
  for (const m of x.mistakes) {
    const lines = scriptHelpLines(m);
    const found = scriptCheck(scriptHelpBare(lines)).filter((f) => m.finds.includes(f.code));
    const box = scriptHelpEl('div', 'sh-example sh-mistake');
    box.appendChild(scriptHelpPair(m, found.filter((f) => !SP_QUIET.includes(f.code)).map((f) => f.line)));
    const says = scriptHelpEl('p', 'sh-says');
    if (found.length) {
      const f = found[0];
      const quiet = SP_QUIET.includes(f.code);
      says.append(scriptHelpEl('span', 'sh-mark' + (quiet ? ' quiet' : ''), quiet ? '…' : '!'), scriptHelpEl('span', '', t('NEO says:') + ' ' + spCheckText(f) + (f.fix ? ' ' + t('It offers:') + ' ' + spFixText(f) + '.' : '')));
    } else {
      const kinds = [...new Set(m.reads)].map((k) => SCRIPT_HELP_KINDS[k]);
      says.append(scriptHelpEl('span', '', t('NEO marks nothing. It reads {what}.', { what: kinds.join(t(' and ')) })));
    }
    box.append(says, scriptHelpEl('p', 'sh-note', m.note));
    el.appendChild(box);
  }
  return el;
}

function scriptHelpStart() {
  const el = scriptHelpEl('section', 'sh-part');
  el.id = 'sh-start';
  el.tabIndex = -1;
  el.innerHTML = `<h3>How it works</h3>
    <p>You type one thing on each line and press Return. NEO works out what the line is from how it’s written, and gives it its look. There’s nothing to indent, extra spaces don’t matter, and the reserved words may have a capital or not.</p>
    <p>NEO only writes the script. The game and the storyboard are built from it, so what this page says a line does happens there.</p>
    <dl class="sh-table sh-keys">
      <dt>Return</dt><dd>The next line. After a name it’s a speech, after a speech it’s a stage direction.</dd>
      <dt>Return on an empty line</dt><dd>Turns it into a name, and back into a stage direction.</dd>
      <dt>☰</dt><dd>The left panel. At the top are the seven kinds of line: tap one to change the line you’re on. Below are the lines to check, and your scenes.</dd>
      <dt>A line underlined, with ! beside it</dt><dd>Something doesn’t work. Tap the ! to see what, often with a fix to take. NEO never changes a line by itself.</dd>
      <dt>A small … beside a line</dt><dd>Nothing is written under it yet.</dd>
      <dt>Tab, and ⌘1 to ⌘7</dt><dd>With a keyboard: the next kind of line, or a kind of your choice.</dd>
      <dt>⌘8</dt><dd>Two people talk at once, or one after the other again.</dd>
    </dl>`;
  return el;
}
function scriptHelpGlance(go) {
  const el = scriptHelpEl('section', 'sh-part');
  el.id = 'sh-glance';
  el.tabIndex = -1;
  el.appendChild(scriptHelpEl('h3', '', 'All of it at a glance'));
  const list = scriptHelpEl('div', 'sh-glance');
  for (const x of scriptHelpParts()) {
    const b = scriptHelpEl('button');
    b.append(scriptHelpEl('code', '', x.glance), scriptHelpEl('span', '', x.title));
    b.onclick = () => go(x.id);
    list.appendChild(b);
  }
  el.appendChild(list);
  return el;
}
function scriptHelpPasted() {
  const el = scriptHelpEl('section', 'sh-part');
  el.id = 'sh-pasted';
  el.tabIndex = -1;
  el.append(scriptHelpEl('h3', '', 'Pasting a script from elsewhere'),
    scriptHelpEl('p', '', 'Everything on this page also works when you paste it, with an empty line between the parts, the way Copy gives it to you. These marks come from Fountain, a plain-text script format. They mean something only in a script you paste or import, not in what you type.'));
  const dl = scriptHelpEl('dl', 'sh-table');
  for (const [a, , b] of SCRIPT_HELP_PASTED) dl.append(scriptHelpEl('dt', '', a.split('\n')[0]), scriptHelpEl('dd', '', b));
  el.appendChild(dl);
  return el;
}

let scriptHelpWas = 0; // how far down it was read, for the next time
// at: the id of a part to open at (else where it was left)
function showScriptHelp(at = '') {
  const open = $('#script-help');
  if (open) { open.neoGo(at || 'start'); return; }
  const editing = !!book && isScript() && !$('#editor-view').hidden && currentTab === 'manuscript';
  const line = editing ? spCaretPara() : null;
  const focused = document.activeElement;
  const sel = window.getSelection();
  const range = focused && focused.isContentEditable && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  const paper = $('#paper-scroll');
  const scrolled = paper ? paper.scrollTop : 0;

  const bd = document.createElement('div');
  bd.id = 'script-help';
  bd.className = 'modal-backdrop';
  bd.innerHTML = `<div class="modal sh-modal" role="dialog" aria-modal="true" aria-labelledby="sh-title">
      <header><h2 id="sh-title">${t('How to type a script')}</h2><button class="btn-gold sh-done">${t('Done')}</button></header>
      <nav aria-label="${t('Contents')}"></nav>
      <div class="sh-text" tabindex="0" role="region" aria-labelledby="sh-title"></div>
    </div>`;
  const text = bd.querySelector('.sh-text');
  const nav = bd.querySelector('nav');
  const go = (id) => {
    const el = bd.querySelector('#sh-' + id);
    if (!el) return;
    text.scrollTop += el.getBoundingClientRect().top - text.getBoundingClientRect().top - 14;
    el.focus({ preventScroll: true });
    follow();
  };
  bd.neoGo = go;
  const close = () => {
    scriptHelpWas = text.scrollTop;
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('resize', pairs);
    bd.remove();
    if (focused && focused.isConnected && focused !== document.body) focused.focus({ preventScroll: true });
    if (range && range.startContainer.isConnected && range.endContainer.isConnected) { sel.removeAllRanges(); sel.addRange(range); }
    if (paper) paper.scrollTop = scrolled;
  };
  const insert = editing ? (blank) => { close(); spPutBlank(blank, line); } : null;

  const item = (id, name) => {
    const b = scriptHelpEl('button', '', name);
    b.dataset.to = id;
    b.onclick = () => go(id);
    nav.appendChild(b);
  };
  const group = (name) => { nav.appendChild(scriptHelpEl('div', 'sh-group', name)); text.appendChild(scriptHelpEl('h2', '', name)); };
  item('start', 'How it works');
  item('glance', 'All of it at a glance');
  text.append(scriptHelpStart(), scriptHelpGlance(go));
  for (const g of SCRIPT_HELP) {
    group(g.group);
    for (const x of g.parts) { item(x.id, x.title); text.appendChild(scriptHelpPart(x, insert)); }
  }
  item('pasted', 'Pasting a script');
  text.appendChild(scriptHelpPasted());

  // the contents follow what's being read
  const follow = () => {
    const parts = [...text.querySelectorAll('.sh-part')];
    const top = text.getBoundingClientRect().top + 60;
    const now = parts.filter((p) => p.getBoundingClientRect().top <= top).pop() || parts[0];
    for (const b of nav.querySelectorAll('button')) {
      const on = 'sh-' + b.dataset.to === now.id;
      if (on === b.classList.contains('on')) continue;
      b.classList.toggle('on', on);
      if (!on) continue;
      nav.scrollTop = Math.max(0, b.offsetTop - nav.clientHeight / 2);
      nav.scrollLeft = Math.max(0, b.offsetLeft - nav.clientWidth / 3);
    }
  };
  text.addEventListener('scroll', follow, { passive: true });
  bd.querySelector('.sh-done').onclick = close;
  bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
  const keys = (e) => {
    e.stopPropagation(); // the script under it doesn't hear them
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') {
      const all = [...bd.querySelectorAll('button, [tabindex="0"]')];
      const k = all.indexOf(document.activeElement);
      if (k < 0) return;
      if (e.shiftKey ? k === 0 : k === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
    }
  };
  document.addEventListener('keydown', keys, true);
  // two people at once: side by side here too, once it can be measured
  const pairs = () => { if (bd.isConnected) for (const box of bd.querySelectorAll('.sh-page')) { const ps = [...box.children]; spPlacePairs(ps, spMarkPairs(ps, spLinesOf(ps))); } };
  document.body.appendChild(bd);
  pairs();
  window.addEventListener('resize', pairs);
  if (document.fonts) document.fonts.load('1em "Courier Prime"').then(pairs).catch(() => {});
  text.focus({ preventScroll: true });
  if (at) go(at); else text.scrollTop = scriptHelpWas;
  follow();
}

// Lines to fill in, under the line the caret was on (after its speech, so no
// speech is cut in two), with the first words to write over selected. ⌘Z
// takes them back as one move
function spPutBlank(blank, line) {
  let p = line && line.isConnected ? line : spParas().pop();
  if (!p) return;
  const lines = spFromFountain(blank.script).map((l) => ({ type: l.type, html: escHtml(l.text) }));
  if (lines[0].type !== 'shot' || ['character', 'paren'].includes(spType(p))) {
    for (let q = p.nextElementSibling; q && ['character', 'dialogue', 'paren', 'shot'].includes(spType(p)) && (['dialogue', 'paren'].includes(spType(q)) || (spType(q) === 'shot' && spInSpeech(q) && q.nextElementSibling && ['dialogue', 'paren'].includes(spType(q.nextElementSibling)))); q = q.nextElementSibling) p = q;
  }
  const body = spBodyOf(p);
  body.focus({ preventScroll: true });
  spCaretToEnd(p);
  const before = new Set(spParas());
  spPasteMany(lines, body, spChapterOf(p));
  const at = spParas().find((q) => !before.has(q) && q.textContent.includes(blank.pick));
  if (at) {
    const from = at.textContent.indexOf(blank.pick);
    selectChars(at, from, from + blank.pick.length);
    spLastPara = at;
    revealCaret();
  }
  spShowElement();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { SCRIPT_HELP, SCRIPT_HELP_PASTED, scriptHelpParts, scriptHelpFor };
