# tripwire

the thing that got me interested in this project was a statistic i didn't
believe at first: companies usually take months to notice someone has broken
into their systems. months. my first thought was that somebody wasn't doing
their job. that turned out to be unfair, and understanding why is basically the
whole idea behind this project.

the problem is that security tools mostly work by watching everything happening
on a network and trying to spot the bad activity mixed in with the ordinary
activity. but almost everything is ordinary. someone downloading a lot of files
might be stealing data, or might be doing their job. so the tool guesses, and
because it's guessing, it's wrong a lot. it cries wolf. after enough false
alarms the people watching stop reading them carefully, and the one real alert
arrives buried in noise.

tripwire takes a different approach, and i think it's genuinely clever — i
didn't invent it, but building it taught me why it works. instead of trying to
spot bad behaviour, you plant bait. you leave a file called `passwords.txt` on a
shared drive. nobody needs it: your colleagues use the real password manager,
and no program was written to read it. it just sits there doing nothing. so if
it's ever opened, there's nothing to interpret. someone is rummaging around
where they shouldn't be.

that's the trick. the hard question is "was that behaviour malicious?" the easy
question is "did anyone touch the thing that nobody has any reason to touch?"
honeytokens — that's the name for this kind of bait — swap the hard question for
the easy one. my job was to build the thing that makes the bait, plants it, and
tells you the second it gets touched.

live demo: [tripwire-ten.vercel.app](https://tripwire-ten.vercel.app)

## what it actually does

there are three parts, and they're simpler than they sound.

it makes the bait. nine different kinds — fake cloud keys, fake api keys, fake
files, fake database rows, fake email addresses, tracking links, a few others.
each one is generated to look exactly like the real version of that thing,
because if the fake looks wrong an intruder ignores it and you catch nothing.

you plant it yourself. the app suggests where each kind belongs, but you know
your own systems better than it does. a fake cloud key goes in a credentials
file on a server. a fake database row goes in a table that would get copied
wholesale if someone dumped your database.

then it watches. every piece of bait quietly points back at a server i run. the
fake file has a link in it. the fake database row has a web address in one of
its fields. so the moment someone uses the bait, a request arrives, and that
request carries information with it — where it came from, what software made it,
what exactly was asked for. the dashboard shows all of it: what's planted,
what's been triggered, where from on a map, and how it looks over time.

## the part i didn't expect to be hard

i assumed the tricky bit would be generating convincing fakes. it wasn't. the
tricky bit was deciding when to actually wake someone up.

it turns out that anything with a public web address gets visited constantly by
things that aren't attackers. search engines crawl it. chat apps like slack
fetch a preview whenever someone pastes a link. automated scanners sweep the
whole internet looking for anything that responds. if i alerted on all of that,
i'd have rebuilt the exact crying-wolf problem this thing exists to avoid.

so a good chunk of the work went into sorting visits into categories — is this a
search engine, a link preview, a scanner, or someone deliberately poking at it?
— and scoring how alarming each one is. only the alarming ones send an alert.
the rest still get recorded, because being able to look at the traffic that was
correctly ignored is the only way to build any confidence that the filtering
works.

## a mistake worth telling you about

the bait has to look real. that's the entire point. i stored some example bait
in the project's own files so the demo would have something to show, and then i
tried to upload the project to github.

github blocked it. it scans everything you upload for accidentally-leaked
passwords and keys, and my fake credentials matched the pattern of a real
payment key perfectly. it couldn't tell the difference, because there wasn't one
to tell. that was the design goal.

this is worse than an annoying error. if a fake key had made it into a public
repository, github would have reported it to the company that issues those keys,
who would have run their automated response for leaked credentials. nothing real
would have leaked, but i'd have manufactured a genuine security incident out of
something that was never real.

the fix was to break the pattern without breaking the illusion. a real cloud key
looks like `AKIA` followed by sixteen characters. the version stored in this
project looks like `AKIA-TW7X2QMD-DECOY41`. to a person skimming a file it still
reads as a cloud key. to a scanner it doesn't match, because of the hyphens.

there's a sequel, which is the part i actually find more useful. i added an
automatic check so it couldn't happen again — and then it happened again anyway,
with a different kind of key, because my check only knew about the one type that
had already burned me. guarding against the specific thing that went wrong is
not the same as guarding against the category. the check now covers eight
different credential formats, and i tested it by deliberately planting each kind
of fake key and confirming it got caught. a test that has never failed hasn't
been shown to work.

## what i learned

the lesson from that mistake generalised further than i expected: anything
realistic enough to fool a human is realistic enough to trip automation. a decoy
needs to be convincing to the target and obviously synthetic to the machinery,
and those two requirements pull against each other constantly.

the other big one came from a bug where all my tests passed and the feature was
completely broken. tests confirm the code does what you told it to. they don't
confirm you told it the right thing. i check things against a running app now,
not just a test suite — and that habit later caught something no test on either
side could have found, where the frontend and the backend each had a perfectly
sensible idea about how logging in should work, and their two sensible ideas
were incompatible.

and honestly, the most useful thing was building the whole dashboard before the
backend existed, guessing at what it would return, then finding out how much of
my guessing was wrong. quite a lot of it was. that was educational in a way that
reading about it wouldn't have been.

## being honest about what it doesn't do

it doesn't prevent anything. if a honeytoken fires, you were already broken
into. the value is finding out in minutes instead of months.

it won't catch a careful attacker who takes only what they came for and never
touches the bait. this is a tripwire, not a fence.

and silence doesn't mean safety. no alerts might mean nobody's in your systems,
or it might mean they never found the bait, or found it and recognised it for
what it was.

## trying it yourself

you'll need node.js. this runs the dashboard on example data, with no backend
and no cloud account needed:

```
npm install
cp .env.local.example .env.local
npm run dev
```

then open `localhost:3000`. the `.env.local` file needs login settings, which
are explained in [docs/cognito-setup.md](docs/cognito-setup.md).

## the full technical detail

this page is the short version. if you want the real engineering detail — the
security decisions and why each one was made, the threat model, how each of the
token types actually works and what it catches — it's all in the
[deep dive](docs/deep-dive.md).
