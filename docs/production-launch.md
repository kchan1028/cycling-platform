# Production launch plan

Launch SurgeIQ Lab in two steps. First, open it to a few invited riders who upload FIT files, with Strava turned
off. Then add Strava, once Strava has said in writing that the way the app stores and analyses rides is allowed.

The public site is already live at `getsurgeiq.com`. Launching means hosting the backend, then rebuilding the site
with the backend's address so that sign-in and sign-up appear. The hosting work is small. Strava's terms are the
hard part, so they come first here.

Written 28 December 2026. Prices and outside rules were read that day and will change. The readings of Strava's
terms are an engineer's, not a lawyer's.

## Strava's current terms conflict with how the app works

Strava's [API Policy](https://www.strava.com/legal/api_policy) and
[API Agreement](https://www.strava.com/legal/api) took effect on 1 June 2026. Two of the policy's rules reach the
core of the product:

| What the policy says | What the app does |
| --- | --- |
| 6.2: Strava data may not stay in a cache longer than seven days, and apart from that cache it may not be stored. | Keeps imported rides, best efforts and load history until the rider disconnects or deletes them. |
| 5.4: Strava data, and data derived from it, may not be processed "for the purposes of analytics, analyses, customer insight generation". | Works out training load, power curves, critical power and ride analysis from it. |

Section 5.2 also bars any use "competitive to Strava", which is broad enough to ask about.

Coaches seeing a rider's Strava data is less clear. Section 6.1 limits each user to their own data, but exempts apps
with room for 9,999 athletes or fewer, which this one would be. Section 5.13 allows access with the rider's "prior
express consent". Against that, 6.2 says data may not be shown to anyone "other than the Strava user using your
Developer Application", and the agreement's summary says the same.

Strava can end access at once if it thinks the terms are broken (Agreement 4.2), and all Strava data must then be
deleted. A launch that depends on Strava could lose every rider's history in a day. The agreement invites developers
to ask when they are unsure, so ask:

> SurgeIQ Lab is a cycling training app. With a rider's permission it imports their own rides and works out training
> load, power bests and progress over a season for that rider.
>
> 1. May we keep a rider's imported rides, and figures worked out from them, for as long as the rider stays connected?
>    We delete them when the rider disconnects, when Strava tells us access was withdrawn, or when a ride is deleted.
> 2. Does section 5.4 allow analysis shown only to the rider whose data it is?
> 3. If the rider agrees in the app, may their own coach see those rides and figures?
> 4. May a rider upload to our app the original files from their own Strava account export?

The local copy you use now runs on the same API and the same terms, so the answer matters there too.

**If Strava says no,** the app stays on FIT uploads, with Wahoo as the next source to look at. If the answer covers
only some of the questions, Strava comes back with just those parts.

### What riders lose without Strava

They upload each ride's FIT file by hand. Planning, the calendar, workout downloads for bike computers and the rider's
own ride analysis all work from FIT files. Heart-rate zones do too, once the rider enters a threshold heart rate in
Profile. These don't, because their data comes only from Strava today:

- marking a ride as a race, which race comparisons need,
- the ride timeline a coach opens (coaches still see the ride's summary, highlights and feedback),
- automatic import and gear.

Decide before inviting anyone whether to build the first two for FIT rides. Uploading by hand is a real chore, and some
invited riders will give up on it. It is acceptable for a first group you know personally, and too much to ask of the
public.

## Eight decisions are yours

The first, sixth and eighth are settled. The second and third hold up the hosting work, and the rest can wait until
the step that needs them.

| # | Decision | Recommendation |
| --- | --- | --- |
| 1 | Launch without Strava first, or wait for its answer? | **Decided 28 December 2026: launch without it.** Send the questions now. |
| 2 | Where does the backend run? | Render for the web service and the scheduler, Supabase Pro for the database. |
| 3 | Which address does the API use? | `api.getsurgeiq.com`. The main address serves files from S3, so putting `/api` there needs extra routing. |
| 4 | Which email provider sends sign-up and reset mail? | Resend: free up to [3,000 emails a month and 100 a day](https://resend.com/pricing), then $20 a month, and it supports SMTP. Decide before step 2 below. |
| 5 | Which address do riders write to for help and privacy requests? | `support@getsurgeiq.com`, forwarded to an inbox you read daily with [Cloudflare Email Routing](https://developers.cloudflare.com/email-routing/). The public site has no contact address today. |
| 6 | Which countries and ages at first? | **Decided 31 December 2026: US only, 18 and over,** until a lawyer has read the points below. Sign-up enforces the age. Keep to the US by inviting only people who tell you they live there. The app doesn't check. |
| 7 | Bring your local data across? | Start fresh. The local database holds demo accounts and Strava data. Upload your own FIT files instead. |
| 8 | How long are unanswered invite requests kept? | **Decided 31 December 2026: 90 days,** then deleted automatically. |

**Ask a lawyer** about the FTC Health Breach Notification Rule, Connecticut's privacy act and Nevada SB 370.
`docs/compliance/regulatory-baseline.json` marks those three as needing legal review because the app holds heart
rate, weight and illness notes. Opening to the EU or UK adds GDPR duties, including a representative there.
Washington's My Health My Data Act may also apply, and it asks for a separate health data policy.

**Cost.** About $39 a month to start: two Render instances at
[$7 each](https://render.com/pricing) and [Supabase Pro from $25](https://supabase.com/pricing). Email, monitoring and
legal fees are extra. The $7 instances have 512 MB of memory, and the web service runs three workers in it. If that
is too tight, the next size is $25. Supabase's free plan isn't suitable: it pauses after a week without use. Pro keeps
daily backups for seven days.

Render has one drawback. It allows at most
[five minutes](https://render.com/docs/deploys) for a process to finish when a new version goes out, and some
scheduled jobs can run for 20. A job cut off that way is marked as failed after five minutes without a sign of life,
then runs again at its next slot. The README says jobs catch up without sending a notice twice, and step 1 tests that
for a job killed partway. A small server running Docker avoids the limit, but then you patch and restart it yourself.

## The launch, in order

"Agent" means a coding agent working in this repository. Anything that needs your accounts, money or signature is
yours.

### 1. Close the gaps in the code (agent)

Each is a small pull request:

- A setting that turns Strava off: `VITE_STRAVA_ENABLED`, off in deployed builds unless set to `true`. The signed-in app
  follows it, and so do the public pages, the privacy and health data policies and the terms.
- The Strava webhook ignores every event while `STRAVA_WEBHOOK_SUBSCRIPTION_ID` is empty, except on a local machine.
  Today it reads them and checks with Strava before deleting anything, so a fake one can't remove a ride, but it can use up
  the app's Strava requests. Strava's address check still has to work, because it comes before the number exists.
- A command that creates the first admin, `create_first_admin`. Sign-up needs an invite, invites need an admin, and
  `seed_demo_admin` uses a public password.
- A test for each scheduled job that kills it partway and runs it again, checking that nothing is lost or emailed twice.
- The outcome of decisions 6 and 8: sign-up for people 18 and over, and invite requests deleted after 90 days.
- README corrections: the API address in the callback examples, and the note that the compose scheduler suits
  production. `docker-compose.yml` is for local use only: it runs in debug mode with a known database password.

**Done when** the changes are merged and CI passes on `main`.

### 2. Open the accounts (you)

- Supabase: a Pro project in a US region. Turn off its Data API, as the README's security section describes.
- Render: a workspace connected to this GitHub repository, in the region nearest the database.
- The email provider: verify the domain and add the SPF, DKIM and DMARC records it gives you in Cloudflare.
- Sentry for errors, an uptime monitor, and a heartbeat monitor for the scheduler.

Put every secret straight into Render's settings or your password manager. Don't paste one into a chat or a file here.

**Done when** a test message from the provider reaches a Gmail inbox, not spam.

### 3. Start the backend (you, with an agent)

Create two Render services from `backend/Dockerfile`:

- **Web service**, with the image's own start command. It also applies database migrations. Point
  `api.getsurgeiq.com` at it.
- **Background worker**, one instance, running `python manage.py run_scheduler`, with the shutdown delay at 300 seconds.

Turn off automatic deploys on both, so a merge can't reach riders before you choose to release it. Leave the health
check on Render's default, which tests the connection. `/api/health/` reports failure whenever the scheduler is behind,
and Render would then stop sending riders to a web service that works.

Give both services the same settings:

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | Supabase session pooler address, ending `?sslmode=require` |
| `DJANGO_SECRET_KEY`, `FIELD_ENCRYPTION_KEY` | Two different new keys. Set the second from the first day: without it, changing the secret key later makes stored tokens unreadable. |
| `DJANGO_ALLOWED_HOSTS` | `api.getsurgeiq.com` |
| `FRONTEND_URL` | `https://getsurgeiq.com` |
| `DJANGO_DEBUG` | Leave unset |
| `ACCOUNTS_INVITE_ONLY` | `true` |
| `DJANGO_NUM_PROXIES` | The number of proxies in front of the app. Measure it on the running service. A wrong number makes the rate limits count the wrong address. |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `DEFAULT_FROM_EMAIL`, `OWNER_EMAIL` | From the email provider |
| `MESSAGE_PUSH_PUBLIC_KEY`, `MESSAGE_PUSH_PRIVATE_KEY`, `MESSAGE_PUSH_SUBJECT` | New keys for phone and browser notifications |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `HEARTBEAT_URL` | From the monitoring accounts |
| Strava, Wahoo and Garmin settings | Leave unset |

Store a copy of `FIELD_ENCRYPTION_KEY` outside Render. A database backup is missing its tokens without it.

**Done when** `https://api.getsurgeiq.com/api/health/` answers 200, the scheduler's jobs show as run, and memory use
stays well under the limit while a long ride uploads.

### 4. Rehearse before anyone is invited (agent, then you)

- Create your admin account: `python manage.py create_first_admin --email <address> --name <name>`. It asks for a password.
- Restore a copy of the production database into an empty one and sign in against it, while the only data in it is yours.
  An untested backup may not work when you need it.
- Stop the scheduler and confirm that the heartbeat alert reaches you. Do the same for the uptime alert.
- Run through `docs/compliance/incident-response.md` once, including suspending both services.
- Trigger one test error and find it in Sentry, with no ride or health data in it.
- Read the privacy policy and terms against what will be live: no Strava, the chosen countries and age, the contact
  address, and Render, Supabase, Sentry and the email provider as companies that handle data.

**Done when** each has been seen to work. Write the dates in the pull request that closes this step.

### 5. Turn on accounts on the public site (you approve, agent runs)

Add `VITE_API_BASE_URL=https://api.getsurgeiq.com/api`, `VITE_CONTACT_EMAIL` and `VITE_SENTRY_DSN` to the build command
in `frontend/aws-static-deploy.config`, and remove `ALLOW_NO_CONTACT_EMAIL=1`. Do a dry run and read its plan. Then
approve the deploy, and change the S3 error document from `404.html` to `app.html` so that signed-in pages survive a
refresh. The deploy doesn't make that last change.

**Done when** you can sign up from an emailed invite on your phone, verify the address, upload a FIT file, see its
analysis, send a planned workout to your bike computer as a file, export your data and delete a test account.

### 6. Invite riders slowly (you)

Use it alone for a week. Then invite three to five riders you can phone, and wait two weeks before inviting more. Check
Sentry and the failed-job list daily during that time.

Pause invites if a rider sees another person's data, a backup fails, or email stops arriving. The first of those also
starts the incident response steps.

### 7. Add Strava, if the answer allows it (both)

- Change storage, analysis or coach access to match what Strava agreed, and keep its reply on file.
- A new app starts with room for one athlete. Strava's
  [rate limit page](https://developers.strava.com/docs/rate-limits/) covers raising it. The first level holds 10
  athletes and the next 9,999, at Strava's discretion. Both come with a requirement for an active Strava subscription
  (API Policy 3.3).
- Set the Strava client id, secret, webhook token and callback address, `https://api.getsurgeiq.com/api/strava/callback/`.
- Confirm that the live backend has the webhook change from step 1, so it ignores events until it knows the
  subscription. Register the webhook, set `STRAVA_WEBHOOK_SUBSCRIPTION_ID` to the number Strava returns, and check that
  an event with any other number is ignored. Only then let riders connect.
- Check that a deleted ride disappears within 48 hours (6.3), and that disconnecting deletes everything within 30
  days (7.4).
- Check the buttons and "Powered by Strava" marks against Strava's current brand rules.

Wahoo and Garmin follow the same pattern: read their terms first, then test with a real device. Neither has been read
for this plan. Both are waiting on the roadmap (items 2 and 3).

## Going back

- **A rider may be seeing someone else's data, or an account is broken into:** suspend both Render services first.
  That stops every request and every email, including from riders already signed in. Follow
  `docs/compliance/incident-response.md`. Before starting the services again, fix the cause and change
  `DJANGO_SECRET_KEY`, which signs everyone out and cancels unused invite and password links. Stored tokens survive,
  because they use `FIELD_ENCRYPTION_KEY`.
- **You want to stop offering accounts, with no risk to data:** rebuild the site without `VITE_API_BASE_URL`, deploy,
  and set the S3 error document back to `404.html`. This only hides sign-in. The backend still answers anyone who calls
  it, so never use this step to contain an incident. Riders can't reach their data until it is back, so email them.
- **A backend release is bad:** redeploy the previous one in Render. Database migrations aren't undone by that, so check
  whether the release had any before choosing this.
- **Data is damaged:** suspend both services and take a copy of the database as it is now. Find out when the damage
  began, then restore a backup from before that into a separate database and check it there. Switch over only once it is
  clean, and recover later rides and check-ins from the copy where you can. An older backup also brings back what riders
  have since removed. Before starting either service, use the copy to repeat every deleted account and ride, withdrawn
  consent, ended coach link, disconnected service and password change made since the backup. If the copy can't be
  trusted for that, ask each rider to confirm their choices before their account opens again. Change `DJANGO_SECRET_KEY`
  as well, before either service starts: the backup also holds old sign-ins, and used invite and password links would
  work again. Remove any invite in the restored list that was already used or withdrawn. Backups go back seven days, so damage
  noticed later than that can't be undone this way.

## Start here

Send Strava the four questions, and answer decisions 2 and 3. An agent can begin turning Strava off (step 1) now.
