# Linear evidence

The story behind each rule in `../SKILL.md`, from the video "Behind The Scenes Of Linear's INSANE Design (w. Linear Team)" by Enrico Tartarotti (2026). Read a rule's entry when a finding is borderline or the user asks why. Quotes are from auto-captions, so wording is approximate.

## Opinion

- **Point of view.** Linear is "an opinionated tool": it shapes how teams work instead of only tracking it. Due dates are among the most requested fields, but "it creates a bad experience for most people if you add due dates to everything because that's not how you should prioritize". So the due date lives in a submenu: "the field exists, but it's not visible unless you actually set it." The team talks to customers closely and still keeps its own point of view. Enrico's point: anyone can now generate a decent-looking tracker in two minutes; what makes a real tool is knowing what it is for.
- **One owner.** No multiple assignees, despite requests: one responsible person per issue, one lead per project and initiative.
- **Input shape.** Project updates are written in a small comment-like input with no templates, keeping updates short and free-form because many people read many of them. Enrico's analogy: an email box invites long text, a chat box invites short messages.
- **Scan.** The health picker (on track, at risk, off track) lets a manager scanning tens or hundreds of projects see where to focus. For agents, one explored placement put each agent session in the sidebar beside other live entities with its status: waiting for input, in progress, done.
- **Fit the job.** A habit tracker benefits from playful feedback such as sounds and a growing tower; an issue that "explodes" would be wrong for Linear. Linear still adds small fun: clearing an inbox of more than five items unlocks Snake, made hard so you lose fast and get back to work, and you can't replay.
- **Intent first.** Most code is now written by agents, so Linear built a review surface. A hackathon idea became its core: an LLM-written, human-oriented explanation of the change, grouped into logically ordered thematic sections instead of an alphabetical file list. It removes the "double translation" from intent to code and back: reviewers judge intent first, then the implementation. The team felt they couldn't ship code review without it. Agent work in general is surfaced through show-changes views and summaries.
- **Honest numbers.** The pull request header shows the count of meaningful changed lines, leaving out tests and generated files, so large changes look as large as they really are. The icon beside it was iterated so the count isn't confused with the PR number or the full line counts.

## Speed

- **Instant.** "It doesn't have loading screens." Linear keeps a copy of the whole workspace in the browser or desktop app; changes go to the server in the background, then to teammates. Co-founder Tuomas had built sync engines at nearly every previous job and spent months on Linear's first. The analogy: a pen whose ink appeared a second late would be near unusable, so a daily tool must feel instant.
- **Keyboard.** The same sync system drives the interface and the keyboard actions, which is part of why the app feels cohesive: quality is a few fundamentals plus thousands of small things.

## Details

- **Type to filter, Selected first, Stays put.** Enrico's "it clicked" moment: his own label picker felt clunky beside Linear's, though they looked alike. Linear's opens with the text box focused, so you type to filter and move with the arrow keys. Selected labels are grouped at the top. A label you select now does not jump to the top, "because it would be weird. I would have to find it again just to toggle it off"; it moves there the next time the menu opens, and deselecting works the same way.
- **Safe path.** Submenus use a triangle-shaped safe zone, so moving the mouse diagonally toward a submenu item doesn't close the menu. The team says they borrowed it from elsewhere.
- **Warm tooltips.** Tooltips are on nearly every button. The first appears after about a second; the next appears instantly, as in the operating system, because you are clearly browsing. Delays differ by element: sidebar icons are quick, others slower.
- **Origin.** Menus animate out of their trigger in the direction they open, down and to the right or down and to the left.
- **Signposts.** The sidebar icon animates to show collapsed or open; its chevron emphasis, speed, and easing are tuned, with hints for drag-to-resize, click-to-close, and the keyboard shortcut. About 30 to 60 minutes went into one such animation; across thousands of details, each user notices one or two and feels "respected by the tool".
- **Purposeful motion.** Dragging an issue into a status bucket animates because it confirms where it went. "If you put animation everywhere, the UI is becoming like a Christmas tree. So if you just pick the elements that you need to animate … it shines more."
- **Derived theme.** "All the themes are just built out of three variables": accent, background, contrast. A system derives about 80 to 90 colors from them with masks. Before the redesign, each theme needed 98 hand-set variables. The aim is personalization without letting users make it look horrible.

## Process

- **Basics first.** "Why build new features if the basics don't work every day?" The team creates many small tasks, because fixing small things matters as much as big ones: big features may win a market, small everyday details keep users. For about two years every engineer has made one quality fix in a weekly quality session; early on it was hard to find things to fix.
- **Directions.** "Usually designers will do a lot of iterations in Figma … but for this one we built out five different directions and tried them out", including in production with the team. The review surface shown was about its fifth version; the start-review button moved many times because the logical start-then-submit flow didn't match how people actually reviewed.
- **Dogfood.** Early on the only features were those the team needed to build Linear itself, starting with issues and projects; a team member calls this a hard-to-copy "cheat code". Internal feedback was so heavy it moved to its own Slack channel. Anyone with strong conviction can push a change through.
- **Polished later.** "Nobody's really waiting for new features." Linear would rather ship later and polished than on time and half-baked. Its long-time tagline, "the issue tracker you'll enjoy using", flipped the top-down tracker built for managers.
