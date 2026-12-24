import "./globals.css";
export const metadata = { title: "OPRA AI", description: "The intelligence behind business." };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sora:wght@300;400;600&display=swap" /></head>
      <body>{children}</body>
    </html>
  );
}
