# Browser

The **Browser** shows the app a live session runs, its dev server, in the right sidebar beside the conversation, so you can look at a change and point at what to fix next.
It is in the [desktop app](desktop-app.md) only; the dashboard in a web browser has none.

- The **Browser** tab, after **PRs** in the [session details sidebar](session-details-sidebar.md), shows it for the live session or subagent the sidebar follows; a past session has none.
  The page stays loaded while you switch to another tab and back, and starts again when the sidebar follows another session.
  Drag the sidebar's edge to make the Browser wider or narrower, up to 960 pixels; with two or more panes side by side the sidebar hides, and with it the Browser.
- The Browser opens on the address you last loaded for that session in the last 30 days, else on the first dev server the session runs.
  A dev server is a job or a service of the session that listens on a port; omp's shared browser is never one.
  The server button lists every dev server the session runs, with its port, and picking one loads it.
  Each reads as its command without the folders before each program, such as `dev-23456: zsh -l -c bun run dev`; hover one for the whole command.
  With none, the Browser says so; start one with **Start dev server** below, or type its address.
  **Start dev server**, under that message and at the bottom of the server menu, starts the project's dev server itself, in the worktree the session works in, as a service the session owns, and loads it in the Browser.
  It runs the `dev` script of the project's `package.json`, else its `start` script, with the package manager its lockfile names, bun, pnpm, yarn, or else npm, on a free port from 20000 to 39999, passed as `PORT` and, to a server that takes it, such as Vite, Next, Astro, or Nuxt, as `--port`.
  A message says what it ran, such as `bun run dev --port 23456`; a server that starts but does not listen within 30 seconds still counts as started, and the server menu lists it once it listens.
  The server is a service of the session, named `dev-` and its port, so the idle stop and the session's end stop it as any other.
  While it starts, the button shows it is busy and the menu item reads **Starting dev server…**.
  It leaves the start to the session when the script sets its own port, such as `--port 3000`, or runs several servers, such as with `concurrently` or `&`, since that port may be another checkout's or one you use.
  It does the same when the project's `.env`, `.env.local`, `.env.development`, or `.env.development.local` points the app at a server on this computer, such as `PUBLIC_API_URL=http://localhost:8000`, since the app would then talk to whatever runs there, maybe the API of another checkout; the session is asked to start that server from the same worktree on its own port too.
  When it cannot, because the project has no `package.json` or no `dev` or `start` script, for one of those reasons, or the server exits as it starts, it asks the session to run its dev server instead, with the reason and the server's last output, and a message shows the reason; a running turn gets it as a follow-up, and the Browser finds the server once it listens.
- **Stop dev server**, below **Start dev server** in the server menu while the session runs one, stops it, whether **Start dev server** or the session started it, and a message names what stopped.
  With two or more, it opens a list of them, each with its ports, and picking one stops that one; a server that listens on several ports, such as Vite with its reload port, is one entry.
  The page it served stays in the Browser until you reload or load another address.
- The address field loads what you type when you press Enter; `localhost:5173` reads as `http://localhost:5173`.
  The address field loads only addresses on this computer, `localhost`, `127.0.0.1`, and `[::1]`.
  The app itself can go anywhere on the web, so a sign-in that goes through Google or another provider and comes back finishes in the Browser, and a sign-in popup opens as a small window of the app with the same sign-ins.
  When a sign-in comes back to `localhost` on the port the app runs on day to day, such as `3000`, the Browser loads the same address on the session's server instead, so the sign-in lands in the app you are testing; this happens when nothing listens on that port or another copy of the same app does.
  A sign-in that comes back to another server of yours, such as the app's API on `8000`, goes there as is.
  A link that opens a new tab opens in your default browser, or, for a page of another omp agents server on this computer, in an omp agents window of its own, signed in.
  An address that fails to load says why under the address.
- Back, Forward, and Reload work as in a browser.
- The **⋯** button at the end of the toolbar holds two actions, so the address field keeps its room in the sidebar:
  **Open in default browser** opens the current address in your default browser, once a page has loaded.
  **Maximize Browser** fills the app's window below the header's tabs with the Browser, toolbar included, and hides the rest of the page from Tab and screen readers until **Restore Browser**, in the same menu, or Escape, pressed in the app too, puts it back in the sidebar.
- **Pick in the app**, the pointer button, starts picking, as in T3 Code: a **Select**, **Region**, **Draw**, and **Erase** switch floats at the top of the app, and the button or Escape stops it.
  **Select**, where picking starts, outlines the element under the pointer, and a click selects it without pressing it in the app; Shift+click adds another, and a click on a selected element drops it.
  With the focus in the app, Tab and Shift+Tab outline the next and previous element instead, Enter selects the outlined one, and Shift+Enter adds it.
  The outlines take the theme's accent, and follow a switch between the light and dark theme while picking.
  Each outline is labeled with the element's React component, else its tag with its id and first two classes, as in T3 Code.
  **Region** drags a box over part of the app, and **Draw** draws a line on it; selected elements and marks add up across modes, and **Erase** removes the box, line, or selected element you click.
  A card beside them takes a comment; **Attach**, or Enter, adds one chip to the session's composer, named after the comment, else the first element's React component or tag, else the page's title, with a picture of the marked part, and stops picking.
  The chip holds the comment, the page's address, and each element's HTML, React component with its file, and selector; hover it to read them.
  It goes after what the composer already holds, and nothing is sent until you send it.
  Escape drops the selection and the marks.
  V, R, D, and E switch to **Select**, **Region**, **Draw**, and **Erase** while picking, as in T3 Code, pressed in the app too.
- **Screenshot**, the camera button, attaches a picture of all the app shows to the composer at once.
  A picture needs the session's conversation open, since attachments live in its composer.
  When the picture cannot be taken or the conversation is closed, **Attach** adds nothing and keeps picking, with the selection and the marks, so you can try again.
- **Screen size**, the toolbar button whose icon shows the size picked, shows the app as a phone, a tablet, or a laptop sees it, to test its responsive layout.
  **Fit panel**, first in its menu and where the Browser starts, fills the Browser as before.
  **Mobile** is an iPhone, 390 by 844 pixels, and **Tablet** an iPad, 768 by 1024: the app gets a touch screen, the device's pixel density, and Safari's user agent, so touch-only styles, `pointer: coarse`, and server-side mobile checks behave as on the device.
  **Desktop** is a 1440 by 900 laptop screen with a mouse and the window's pixel density.
  A new user agent applies from the next request, so reload a page whose server picks its layout from it; a Browser that opens on a size loads its first page twice, the second time as the device.
  While **Mobile** or **Tablet** is picked, the menu's **Rotate to landscape** or **Rotate to portrait** turns it, and the menu lists each touch size turned the same way.
  A size bigger than the Browser shrinks to fit it, and a smaller one sits centered at its real size on a muted background; the size and the zoom show above it, such as `390×844 · 62%`, and it never grows past 100%.
  Picking keeps the mouse while a touch screen is emulated, so **Select**, **Region**, and **Draw** work as on **Fit panel**.
  A picture from **Attach** or **Screenshot** is taken at the size's own width, at 1×, whatever the zoom, and its chip or name says the size, such as `Mobile, 390×844`.
  The Browser keeps the size and its rotation for each session for 30 days, and its review tabs show the same size.
- The Browser keeps its own cookies and storage across launches, apart from the dashboard's, so an app you signed in to stays signed in.

## Canvas

- **Canvas**, the frame button in the Browser's toolbar, opens the session's app as frames on a board that fills the window below the header's tabs, as in Figma, to change how it looks and then have the session make the change in the code.
  The first time, it shows the Browser's page at its size, or at **Desktop** for **Fit panel**; **Add frame** adds the page at **Mobile**, **Tablet**, or **Desktop**, beside the others.
  Each frame is the live app, named by its page and then its size, such as `localhost:3000/ Desktop 1440×900`: drag its name to move it, and its close button, always shown at the name's end, removes it.
  Drag the board or scroll to move around, Ctrl or ⌘ with the wheel, or a pinch, zooms, and **Zoom to fit** shows every frame; the **Hand** mode, H, drags over the frames too, and **Interact**, I, lets you use the app in them.
  The bar at the top names the page a new frame shows and holds Undo, Redo, and the zoom.
- The keyboard reaches the whole Canvas: the board has the focus when it opens, and the arrow keys pan it, 200 pixels at a time with Shift.
  Tab goes on to each frame's name, where the arrow keys move the frame, 100 pixels at a time with Shift, and Enter puts the focus in its page; Tab itself skips the pages, so it goes from frame to frame.
  In the page, in **Select**, Tab and Shift+Tab outline the next and previous element, Enter selects the outlined one, and V, I, and H still switch the tool, H putting the focus back on the frame's name; Escape clears the selection, then goes back to the frame's name.
- The frames' outlines follow a switch between the light and dark theme while the Canvas is open.
- In **Select**, V, a click on an element in a frame selects it and outlines it in blue without pressing it; the inspector beside the board titles it with its tag, names the React component it is in and its source file, and lists its layout, spacing, size, fill, border, and text styles.
  Values read as in Figma: a color nothing shows through reads `transparent` over a checkerboard, and sizes drop needless decimals, such as `16px`.
  Direction, Align, Justify, and Gap show only for a flex or grid element, as they change nothing elsewhere.
  Changing a value shows it at once in every frame of that page, and the element's text, when it holds text alone, changes the same way.
  **Only at** the frame's size keeps a change to frames of that size, such as a padding for **Mobile** alone.
  Changes appear under **Changes**, each with its old and new value; remove one, or Undo with ⌘Z and Redo with ⇧⌘Z.
  A field set back to the value the code renders drops its change.
- **Apply** sends the changes to the session as one message, with a picture of each frame they show in, after the turn it is running if any; it names each element's file, component, and selector, and asks the agent to use the project's tokens and components.
  Sent changes stay on the app until the session's turn ends; then the Canvas checks each frame, and each change the code now renders leaves, while the others stay marked **Not in the source**, ready to apply again.
  **Check source** checks again, such as after you edited the code yourself.
- The Canvas keeps its frames and changes for each session for 30 days; Escape or its close button goes back to the Browser.
- Only an element of the page itself, not one inside a frame of the page, can be selected.

## Review visuals

- A session the dashboard started adds a list of pages to review to its reply after it changes something you should look at, above any suggested prompts; the list itself does not show in the reply.
- **Review visuals**, the eye button under a reply that lists pages, beside its copy button, shows the Browser and opens one tab per page of that reply, up to 8, after the session's own **App** tab, and shows the first.
  The eye button with violet sparkles in the Browser's toolbar does the same for the latest reply's pages; its tooltip names them.
  A listed page of another omp agents server on this computer, such as the session's test server, opens signed in, in an omp agents window of its own instead of a tab; that window shows the first of that server's pages.
- The tabs look like a browser's: the shown tab joins the toolbar below it, the **App** tab is pinned at the start as its icon alone, and each review tab has the sparkles the page marks the agent's work with, then its name.
- The Left and Right arrow keys move between tabs once one has the focus.
- Hover a review tab, or tab to it, to show its close button; a middle click closes it too, and closing the shown tab shows the one after it, else the one before, and gives that tab the focus.
- Each tab keeps its page loaded while another shows, and a page's note, such as "Open the Sync tab", shows above it.
- Picking and **Screenshot** work on the tab shown, as on the **App** tab.
- A review tab does not change the address the **App** tab opens on next time.
- Clicking **Review visuals** again opens the session's latest list in place of the review tabs open.
- Only pages on this computer open; a listed address elsewhere is left out.
