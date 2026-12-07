document.addEventListener("DOMContentLoaded", () => {
  // Mobile navigation toggle
  const navToggle = document.getElementById("navToggle");
  const navMenu = document.getElementById("navMenu");

  if (navToggle && navMenu) {
    navToggle.addEventListener("click", () => {
      const isOpen = navMenu.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", String(isOpen));
    });

    navMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        navMenu.classList.remove("open");
        navToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Hide the header while scrolling down, reveal it when scrolling up
  const navbar = document.querySelector(".navbar");
  if (navbar) {
    let lastY = window.scrollY;

    const updateHeader = () => {
      const y = Math.max(0, window.scrollY);
      const menuOpen = navMenu && navMenu.classList.contains("open");

      if (menuOpen) {
        // Keep the header on screen while the mobile menu is open
        navbar.classList.remove("is-hidden");
      } else if (y < 80) {
        navbar.classList.remove("is-hidden");
      } else if (y > lastY + 4) {
        navbar.classList.add("is-hidden");
      } else if (y < lastY - 4) {
        navbar.classList.remove("is-hidden");
      }

      lastY = y;
    };

    window.addEventListener("scroll", updateHeader, { passive: true });
  }

  // Subtle glowing network mesh behind the hero
  const canvas = document.getElementById("networkCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  let particles = [];
  let animationId;

  function resizeCanvas() {
    const hero = canvas.parentElement;
    canvas.width = hero.clientWidth;
    canvas.height = hero.clientHeight;
    initParticles();
  }

  function initParticles() {
    const count = Math.min(34, Math.floor(canvas.width / 38));
    particles = Array.from({ length: count }, () => ({
      x: canvas.width * (0.35 + Math.random() * 0.65),
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.3,
      vy: (Math.random() - 0.5) * 0.3,
      radius: Math.random() * 1.8 + 1,
    }));
  }

  function drawNetwork() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < canvas.width * 0.3 || p.x > canvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(125, 211, 252, 0.45)";
      ctx.fill();

      for (let j = i + 1; j < particles.length; j++) {
        const q = particles[j];
        const dist = Math.hypot(p.x - q.x, p.y - q.y);

        if (dist < 135) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - dist / 135) * 0.18})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    animationId = requestAnimationFrame(drawNetwork);
  }

  resizeCanvas();
  drawNetwork();
  window.addEventListener("resize", () => {
    cancelAnimationFrame(animationId);
    resizeCanvas();
    drawNetwork();
  });
});
