# Hospital Triage App (emergency_waitlist)

An emergency room triage web app that helps **staff** and **patients** have a smoother experience at the hospital 

| Patients can | Staff can |
|--|--|
| Check in with their name, email, injury type and pain level | Sign in and see the **full list of patients** |
| Sign in with **name + unique email** to see an **approximate wait time** | Reprioritise patients (necessary attention up or down) |
| Watch the wait time **update automatically** as patients are treated | Start treatmnent (assigns a free room) and remove patients who have been seen |

The queue is ordered by two things: **severity of injury** and **length of time already in the queue**.
 
> Every page has a **hamburger menu** (the ☰ button, top right) for navigation.

## 📸 Screenshots
 
| Home | Hamburger menu |
|---|---|
| ![Home page](images/Home.png) | ![Hamburger menu](images/hamburger%20menu.png) |
 
| Patient check-in | Patient wait time |
|---|---|
| ![Patient check-in](images/Patient%20page.png) | ![Patient wait time](images/wait%20time%20page.png) |
 
| Staff dashboard | Menu on a phone |
|---|---|
| ![Staff dashboard](images/Staff%20page.png) | ![Mobile menu](images/Mobile%20hamburger%20menu.png) |

# Part 1: Developer guide (setup and run locally)

## Tech stack
| Layer | Technology |
|---|---|
| Front end | HTML, CSS, JavaScript |
| Back end | Node.js + Express 5 |
| Database | MySQL with the `mysql2` driver |
| Config | `dotenv` (`.env` file) |

## Project structure
 
```
emergency_waitlist/
├── server.js               ← Express server + all API routes
├── package.json
├── .env.example            ← copy to ".env" and fill in
├── .gitignore
├── database/
│   └── schema.sql          ← creates the database, 7 tables and sample data
├── public/                 ← everything the browser loads
│   ├── index.html          ← Home
│   ├── user.html           ← Patient check-in
│   ├── wait.html           ← Patient sign-in and wait time
│   ├── admin.html          ← Staff sign-in and dashboard
│   ├── css/styles.css      ← design system + hamburger menu
│   └── js/                 ← common.js, menu.js, user.js, wait.js, admin.js
└── docs/
    ├── db.md               ← database design (Lab 11)
    ├── schema.png          ← ERD (Lab 11)
    ├── design_system.md    ← design system (Lab 10)
    └── screenshots/
```
 
## Setup
 
### 1️⃣ Install the tools
- [Node.js](https://nodejs.org/) (npm comes with it)
- [MySQL Server](https://dev.mysql.com/downloads/mysql/) and MySQL Workbench
 
### 2️⃣ Get the code
 
```bash
git clone https://github.com/YOUR-USERNAME/emergency_waitlist.git
cd emergency_waitlist
```
 
### 3️⃣ Create the database
Open `database/schema.sql` in MySQL Workbench and run it (lightning icon), sql
 
> ⚠️ The script **drops and recreates** the `hospital_triage` database, so run it only when you want a fresh start.
 
### 4️⃣ Install the packages
 
```bash
npm install
```
 
### 5️⃣ Create your `.env` file
Create an `.env` **in the project root** and fill in values 

 
| Setting | Meaning | Example |
|---|---|---|
| `DB_HOST` | Where MySQL runs | `127.0.0.1` |
| `DB_PORT` | MySQL port | `3306` |
| `DB_USER` | MySQL user | `root` |
| `DB_PASSWORD` | **Your** MySQL password | `my_password` |
| `DB_NAME` | Database name | `hospital_triage` |
| `PORT` | Web server port | `3000` |
| `ADMIN_PASSCODE` | Shared passcode for staff sign-in | `4567` |
| `QUEUE_AGING_MINUTES` | Minutes of waiting worth +1 queue point | `30` |
 
 
### 6️⃣ Start the app
 
```bash
node server.js
```
 
You should see: `Hospital Triage running at http://localhost:3000`
 
### 7️⃣ Open it
Go to **http://localhost:3000** in your browser. Stop the server with `Ctrl + C`.
 
## Sample data
 
`schema.sql` adds sample patients so you can try the app straight away.
 
| Patient (full name) | Email | Status |
|---|---|---|
| Maya Chen | `maya.chen@example.com` | Waiting |
| Liam Patel | `liam.patel@example.com` | Waiting |
| Sofia Rossi | `sofia.rossi@example.com` | Waiting |
| Ava Nguyen | `ava.nguyen@example.com` | Waiting |
| Noah Tremblay | `noah.tremblay@example.com` | In treatment |
 
| Staff username | Role |
|---|---|
| `srivera` | Nurse |
| `pshah` | Doctor |
| `amorgan` | Admin |
 
All staff sign in with their username and the `ADMIN_PASSCODE` from `.env`.
 
## How the queue works
 
| Step | Rule |
|:---:|---|
| 1 | **Severity:** each patient has a *necessary attention* level from 1 to 10. It starts equal to the pain level they reported, and staff can raise or lower it. |
| 2 | **Time in the queue:** +1 point for every 30 minutes waited, up to +5 |
| 3 | **Queue score** = necessary attention + waiting bonus |
| 4 | Patients are ranked by score, highest first. Ties go to whoever arrived first. |
| 5 | **Approximate wait** = the average treatment time of every waiting patient ranked ahead (Low 10 min, Moderate 15, High 20, Critical 30) |
 
The ranking and wait time are calculated by the server each time they are requested, so they stay current as patients are treated or removed. The estimate assumes patients are treated one after another, so it is a rough guide only.
 
## API reference
 
| Method | Route | Who | What it does |
|---|---|---|---|
| `GET` | `/api/injury-types` | Anyone | List of injury types for the check-in form |
| `POST` | `/api/checkin` | Patient | Creates the patient (if new) and a triage entry |
| `POST` | `/api/signin` | Patient | Name + email → position and approximate wait time |
| `POST` | `/api/admin/login` | Staff | Username + passcode → session token |
| `POST` | `/api/admin/logout` | Staff | Ends the session |
| `GET` | `/api/admin/queue` | Staff | The **full list of patients**, ranked |
| `POST` | `/api/admin/entries/:id/attention` | Staff | `{"direction":"up"}` or `"down"`; recorded in `attention_log` |
| `POST` | `/api/admin/entries/:id/treat` | Staff | Starts treatment and takes a free room |
| `POST` | `/api/admin/entries/:id/remove` | Staff | Removes the patient from triage and frees the room |
 
Staff routes need the header `Authorization: Bearer <token>` (the web page does this automatically).
 
## Design notes
 
| Topic | Decision |
|---|---|
| Patient identifier | **Email** (unique in the `Patient` table), used together with the patient's name to sign in |
| Staff sign-in | Username from the `staff` table + one shared passcode from `.env`. |
| Separate patient and staff areas | The patient pages and the staff dashboard never link to each other. Both are reached from Home. |
| Security basics | All SQL uses placeholders (no SQL injection), text is escaped before it is shown, and `.env` stays out of GitHub |
| Accessibility | Keyboard-friendly menu (Esc closes it), visible focus rings, labelled form fields, colour never used alone |
 
---
 
# 📖 Part 2: User guide
 
## For patients
 
### 1. Check in
1. Open the app and choose **Check in** (or ☰ → *Patient check-in*).
2. Enter your **first name, last name, email and date of birth**. Phone is optional.
3. Tap the **type of injury** and your **level of pain** (1 = not bad, 10 = unbearable).
4. Press **Submit Entry**. You will see your approximate wait time straight away.
 
> 📧 Your **email is your unique ID**. Remember the exact name and email you used, because you need them to sign in.
 
### 2. See your wait time
1. Choose **My wait time** (or ☰ → *My wait time*).
2. Sign in with your **full name** and **email**.
3. You will see your approximate wait, how many patients are ahead of you, your place in line and your urgency.
4. The page **updates by itself every 20 seconds**, so the estimate gets shorter as patients are treated. Press **Refresh now** to update it immediately.
5. Press **Sign out** when you are done.
 
| What you might see | What it means |
|---|---|
| ⏱️ A time such as **35 min** | Your approximate wait |
| **No wait** | You are next |
| ✅ *You are being treated now* | A room is ready for you. Follow the nurse's instructions. |
| *No patient found with that name and email* | Check your spelling, or check in first |
 
If your symptoms get worse, tell the nurse at the desk straight away. The wait time is only an estimate.
 
## For staff (administrators)
 
### 1. Sign in
1. Open the app and choose **Staff dashboard** (or ☰ → *Staff dashboard*).
2. Enter your **username** and the **staff passcode**, then press **Sign in**.
 
### 2. Read the full list of patients
| Column | Meaning |
|---|---|
| Rank | Position in the queue (1 = seen first) |
| Patient | Name and email |
| Injury Type / Pain Level | What the patient reported |
| Necessary Attention | Severity rating out of 10 (1 = less significant, 10 = most). Staff can change it. |
| Queue Score | Necessary attention + points for time waited (+1 per 30 minutes) |
| Time Waited | How long the patient has been in the queue |
| Status | Waiting (with their estimated wait) or In treatment (with the room) |
 
The three boxes at the top show how many patients are waiting, how many are in treatment and the longest wait. The list **refreshes every 15 seconds**, or press **Refresh**.
 
### 3. Manage a patient
1. Press **Select** on the patient's row. The panel below shows *Selected Entry*.
2. Choose an action:
 
| Button | What it does |
|---|---|
| ⬆️ **Increase Necessary Attention** | Raises severity by 1 (maximum 10), so the patient moves up the list |
| ⬇️ **Decrease Necessary Attention** | Lowers severity by 1 (minimum 1) |
| 🩺 **Start Treatment** | Moves the patient to *In treatment* and gives them a free room. Everyone behind moves up and their wait time shrinks. |
| 🗑️ **Remove From Triage** | Takes the patient off the list (asks you to confirm) and frees their room |
 
3. A green message confirms what happened. Every attention change is saved in the history table with the staff member's name.
4. Press **Sign out** when you are finished. Sessions also end after 8 hours.
 
---
 
##  Troubleshooting
 
| Problem | Likely cause | Fix |
|---|---|---|
| `Access denied for user 'root'` | Wrong password in `.env` | Check `DB_PASSWORD` |
| `ECONNREFUSED 127.0.0.1:3306` | MySQL is not running | Start the MySQL service |
| `Unknown database 'hospital_triage'` | `schema.sql` was not run | Run step 3 of the setup |
| `Cannot find module 'express'` | Packages not installed | Run `npm install` |
| `EADDRINUSE ... 3000` | Port 3000 is in use | Change `PORT` in `.env` |
| Staff sign-in says it is not set up | `ADMIN_PASSCODE` is missing | Add it to `.env` and restart |
| The pages look unstyled | Opened the HTML file directly | Always use `http://localhost:3000` with the server running |