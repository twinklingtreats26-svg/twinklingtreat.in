TWINKLING TREATS — D2 WEBSITE UPGRADE

This is the D2 feature-development version of the Twinkling Treats frontend.

FILES
- index.html: main website
- styles.css: responsive premium styling
- script.js: product filters, product detail dialog, shopping bag, custom cake enquiry, WhatsApp checkout, testimonials
- catalogue.html: printable product catalogue (use browser Print > Save as PDF)
- README.txt: setup notes

RUN LOCALLY
1. Keep all files in the same folder.
2. Open the folder in VS Code.
3. Open index.html with Live Server, or double-click index.html.
4. Open catalogue.html to view/print the catalogue.

CONFIGURE BEFORE PUBLISHING
In script.js update:
- BUSINESS_WHATSAPP with your business number including country code, digits only (example format: 919876543210).
- INSTAGRAM_URL with your real Instagram profile URL.
Replace sample testimonials with real customer reviews. Update product names and descriptions to match your actual menu.

IMPORTANT
- No backend, database, payment gateway or server-side order storage is included.
- Product prices are deliberately shown as "Price on enquiry"; no unconfirmed prices have been invented.
- WhatsApp forms open a pre-filled message for the customer to send. They do not automatically submit orders.
- Product visuals are CSS/emoji placeholders. Replace them with your own licensed product photographs before production.

GIT D2 WORKFLOW
If this folder is a separate clone, open a terminal in this folder and create a feature branch:
  git checkout -b feature/d2-website-upgrade
Then review:
  git status
  git add .
  git commit -m "Upgrade Twinkling Treats frontend"
  git push -u origin feature/d2-website-upgrade
Create a Pull Request on GitHub to merge feature/d2-website-upgrade into master after testing.
