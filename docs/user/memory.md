# Memory

Memory is a set of short notes that every agent can read, so a new chat does not start from zero.
Open **Memory** under **More** in the sidebar to see and change them.

There is one set of notes for each project, and one for the whole device. Use the device notes for
things that are true everywhere, such as how you like replies to be written. To go straight to a
project's notes, right-click the project in the sidebar and select **Memory**.

## How notes get there

Each chat gets the notes with your message, and agents add a line when they learn something
worth keeping. You can also tell an agent to remember something, or write notes yourself and select
**Save**.

Agents can miss a note or save something wrong, so look through the page now and then. Do not keep
passwords or keys here: every agent can read all of it.

Chats without a project use only the device notes. A project's notes stay on the device when you
remove the project from the app, but adding the project again starts a new, empty set.

## Where the notes are

The notes are ordinary Markdown files in the `memory` folder of the app's data folder, so you can open
that folder in another app, such as Obsidian.
