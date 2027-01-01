const t = (value) => window.__t(value);

let turnstileScript;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileScript ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error("Turnstile did not load"));
    };
    const timeout = setTimeout(fail, 12000);
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.addEventListener(
      "load",
      () => {
        if (!window.turnstile) return fail();
        clearTimeout(timeout);
        resolve(window.turnstile);
      },
      { once: true },
    );
    script.addEventListener("error", fail, { once: true });
    document.head.appendChild(script);
  }).catch((error) => {
    turnstileScript = undefined;
    throw error;
  });
  return turnstileScript;
}

async function formChallengeToken(form, action) {
  const sitekey = form.dataset.turnstileSitekey;
  if (!sitekey) return "";
  const turnstile = await loadTurnstile();
  const container = form.querySelector(".soon-challenge, .ux-challenge");
  let widget, timeout;
  try {
    return await new Promise((resolve, reject) => {
      const fail = () => {
        reject(new Error("Turnstile verification failed"));
        return true;
      };
      timeout = setTimeout(fail, 120000);
      widget = turnstile.render(container, {
        sitekey,
        action,
        execution: "execute",
        appearance: "interaction-only",
        size: form.getBoundingClientRect().width < 300 ? "compact" : "flexible",
        language: document.documentElement.lang,
        theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
        "response-field": false,
        callback: resolve,
        "error-callback": fail,
        "expired-callback": fail,
        "timeout-callback": fail,
      });
      turnstile.execute(widget);
    });
  } finally {
    clearTimeout(timeout);
    if (widget !== undefined) turnstile.remove(widget);
  }
}

function wireSelect(prefix) {
  const button = document.getElementById(prefix),
    list = document.getElementById(prefix === "sup-issue" ? "sup-list" : "ux-req-list"),
    value = document.getElementById(`${prefix}-v`);
  if (!button || !list || !value) return;
  const field = button.closest(".input-field"),
    options = [...list.children];
  let highlighted = -1;
  const mark = (index) => {
    highlighted = index;
    options.forEach((option, i) => option.classList.toggle("is-hl", i === index));
    if (options[index]) {
      button.setAttribute("aria-activedescendant", options[index].id);
      options[index].scrollIntoView({ block: "nearest" });
    }
  };
  const close = () => {
    list.hidden = true;
    field.classList.remove("is-open");
    field.closest(".ux-req-f")?.classList.remove("is-up");
    button.setAttribute("aria-expanded", "false");
    button.removeAttribute("aria-activedescendant");
  };
  const open = () => {
    list.hidden = false;
    field.classList.add("is-open");
    field.closest(".ux-req-f")?.classList.add("is-up");
    button.setAttribute("aria-expanded", "true");
    mark(
      Math.max(
        0,
        options.findIndex((option) => option.dataset.v === value.value),
      ),
    );
  };
  const choose = (index) => {
    const option = options[index];
    if (!option || button.disabled) return;
    value.value = option.dataset.v;
    const label = button.querySelector("span");
    if (label) label.textContent = option.textContent;
    else button.firstChild.textContent = option.textContent;
    button.classList.remove("is-empty");
    button.removeAttribute("aria-invalid");
    options.forEach((item, i) => item.setAttribute("aria-selected", String(i === index)));
    close();
    button.focus();
    const wrapper = button.closest(".input");
    wrapper?.classList.remove("is-error");
    wrapper?.querySelector(".input-message")?.setAttribute("hidden", "");
  };
  button.addEventListener("click", () => (list.hidden ? open() : close()));
  button.addEventListener("keydown", (event) => {
    if (list.hidden && ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      open();
      return;
    }
    if (list.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") close();
    else if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      if (event.key === "Enter" || event.key === " ") choose(highlighted);
      else
        mark(
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? options.length - 1
              : Math.max(0, Math.min(options.length - 1, highlighted + (event.key === "ArrowDown" ? 1 : -1))),
        );
    }
  });
  options.forEach((option, index) => {
    option.addEventListener("pointerdown", (event) => event.preventDefault());
    option.addEventListener("click", () => choose(index));
    option.addEventListener("pointermove", () => mark(index));
  });
  document.addEventListener("pointerdown", (event) => {
    if (!field.contains(event.target)) close();
  });
  button.form?.addEventListener("vickand:sending", close);
  button.form?.addEventListener("reset", () => {
    value.value = "";
    const label = button.querySelector("span");
    if (label) label.textContent = t("-Select option-");
    button.classList.add("is-empty");
    options.forEach((item) => item.setAttribute("aria-selected", "false"));
    close();
  });
}
wireSelect("ux-req-help");
wireSelect("sup-issue");

function celebrateSubmission(button) {
  if (window.__reduced || typeof button.animate !== "function") return;
  const colors = ["#ff5c00", "#e9e037", "#2ecf49", "#2f9de1", "#7a47d3"];
  const bounds = button.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.className = "subscribe-confetti";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);

  const particleCount = 42;
  const animations = [];
  for (let i = 0; i < particleCount; i++) {
    const particle = document.createElement("span");
    const size = 6 + Math.random() * 6;
    Object.assign(particle.style, {
      left: `${bounds.left + bounds.width / 2}px`,
      top: `${bounds.top + bounds.height / 2}px`,
      width: `${size}px`,
      height: `${Math.random() < 0.5 ? size : size * 0.45}px`,
      backgroundColor: colors[i % colors.length],
      borderRadius: Math.random() < 0.4 ? "50%" : "2px",
    });
    layer.append(particle);
    const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.4;
    const distance = 90 + Math.random() * 150;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance * 0.8;
    animations.push(
      particle.animate(
        [
          { transform: "translate(-50%,-50%) scale(.3) rotate(0)", opacity: 1 },
          {
            transform: `translate(${x}px,${y}px) scale(1) rotate(${Math.random() * 540 - 270}deg)`,
            opacity: 1,
            offset: 0.3,
          },
          {
            transform: `translate(${x * 1.1}px,${y + 160}px) scale(.9) rotate(${Math.random() * 720 - 360}deg)`,
            opacity: 0,
          },
        ],
        {
          duration: 2400 + Math.random() * 1600,
          delay: Math.random() * 120,
          easing: "cubic-bezier(.15,.7,.3,1)",
          fill: "forwards",
        },
      ).finished,
    );
  }
  Promise.allSettled(animations).then(() => layer.remove());
}

function configureForm(form, kind) {
  if (!form) return;
  let previous = "",
    requestId = "",
    sending = false,
    supportSession = 0;
  const submit = form.querySelector('button[type="submit"]'),
    label = submit?.querySelector(".soon-btn-label,.ux-req-label,span") || submit;
  const original = label?.textContent;
  const contactConfirmation = form.querySelector(".ux-req-ok");
  const supportModal = kind === "support" ? form.closest(".sup-modal") : null;
  let status = form.querySelector(".form-status");
  if (!status) {
    status = document.createElement("p");
    status.className = "form-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.appendChild(status);
  }
  status.classList.add("form-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const setStatus = (message, error = false) => {
    status.textContent = message;
    status.hidden = false;
    status.dataset.error = String(error);
  };
  const waitlistEmail = kind === "waitlist" ? form.querySelector('input[type="email"]') : null;
  const waitlistBox = waitlistEmail?.closest(".input");
  const waitlistMessage = waitlistBox?.querySelector(".input-message");
  const project = form.querySelector("#ux-req-msg");
  const projectCounter = form.querySelector(".ux-project-count");
  const projectIsShort = () => project.value.trim().length < project.minLength;
  const refreshProjectCount = (showEmptyError = false) => {
    const length = project.value.trim().length;
    const tooLong = length > project.maxLength;
    projectCounter.textContent = `${length} / ${tooLong ? project.maxLength : project.minLength}`;
    projectCounter.dataset.invalid = String(tooLong || ((length > 0 || showEmptyError) && projectIsShort()));
  };
  if (project) refreshProjectCount();
  let resetTimer;
  let buttonWidthAnimation;
  const setWaitlistDone = (done) => {
    const tick = submit.querySelector(".tick");
    const animateWidth =
      !window.__reduced && typeof submit.animate === "function" && getComputedStyle(form).flexDirection !== "column";
    const previousWidth = animateWidth ? submit.getBoundingClientRect().width : 0;
    buttonWidthAnimation?.cancel();
    label.textContent = done ? t("Subscribed") : original;
    if (animateWidth) {
      // Measure the destination at its final icon width, then let the authored tick transition play.
      tick.style.width = done ? "20px" : "0px";
      tick.style.marginRight = done ? "0px" : "";
      tick.style.transition = "none";
      const targetWidth = submit.getBoundingClientRect().width;
      tick.style.width = "";
      tick.style.marginRight = "";
      void tick.offsetWidth;
      tick.style.transition = "";
      if (previousWidth !== targetWidth) {
        buttonWidthAnimation = submit.animate([{ width: `${previousWidth}px` }, { width: `${targetWidth}px` }], {
          duration: done ? 350 : 300,
          easing: done ? "cubic-bezier(.3,1.3,.5,1)" : "ease",
        });
      }
    }
    form.classList.toggle("is-done", done);
    waitlistEmail.readOnly = done;
    waitlistBox.classList.toggle("is-success", done);
    waitlistMessage.textContent = t(done ? "Thanks! You’re subscribed." : "Enter a valid email address");
    waitlistMessage.hidden = !done;
    if (done) submit.setAttribute("aria-disabled", "true");
    else submit.removeAttribute("aria-disabled");
  };
  const resetWaitlist = () => {
    if (!form.classList.contains("is-done")) return;
    clearTimeout(resetTimer);
    setWaitlistDone(false);
  };
  if (waitlistEmail) {
    waitlistEmail.addEventListener("focus", resetWaitlist);
    waitlistEmail.addEventListener("pointerdown", resetWaitlist);
  }
  form.addEventListener("animationend", (event) => {
    if (event.animationName === "soon-shake") form.classList.remove("is-shake");
  });

  const setMessageDone = (done) => {
    form.classList.toggle("is-done", done);
    label.textContent = done ? t("Request sent") : original;
    if (contactConfirmation) contactConfirmation.hidden = !done;
    form.querySelectorAll("input.input-control, textarea").forEach((field) => {
      field.readOnly = done;
    });
    if (done) submit.setAttribute("aria-disabled", "true");
    else submit.removeAttribute("aria-disabled");
  };
  if (contactConfirmation) {
    const resetContact = () => {
      if (form.classList.contains("is-done")) setMessageDone(false);
    };
    form.addEventListener("focusin", resetContact);
    form.addEventListener("pointerdown", (event) => {
      if (!event.target.closest('button[type="submit"]')) resetContact();
    });
  }

  const setFieldError = (field, invalid) => {
    const control = field.type === "hidden" ? document.getElementById(field.id.replace(/-v$/, "")) : field;
    const wrapper = control?.closest(".input");
    wrapper?.classList.toggle("is-error", invalid);
    if (invalid) control?.setAttribute("aria-invalid", "true");
    else control?.removeAttribute("aria-invalid");
    const message = wrapper?.querySelector(".input-message");
    if (message) message.hidden = !invalid;
    return control;
  };
  form.addEventListener("reset", () => {
    form.querySelectorAll("[aria-invalid]").forEach((field) => setFieldError(field, false));
    if (project) queueMicrotask(() => refreshProjectCount());
    form.classList.remove("is-shake");
    setStatus("");
    if (supportModal) {
      clearTimeout(resetTimer);
      supportSession++;
      previous = "";
      requestId = "";
      setMessageDone(false);
    }
  });
  if (supportModal) {
    form.addEventListener("vickand:close-support", () => {
      clearTimeout(resetTimer);
      supportSession++;
    });
  }

  form.addEventListener("input", (event) => {
    if (waitlistEmail) resetWaitlist();
    setFieldError(event.target, false);
    if (project && event.target === project) refreshProjectCount();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending || form.classList.contains("is-done") || supportModal?.classList.contains("is-sent")) return;
    let firstInvalid;
    form.querySelectorAll("[required]").forEach((field) => {
      const valid =
        field.type === "checkbox"
          ? field.checked
          : field.type === "email"
            ? field.validity.valid && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(field.value.trim())
            : field === project
              ? !projectIsShort() && field.value.trim().length <= project.maxLength
              : Boolean(field.value.trim());
      const target = setFieldError(field, !valid);
      if (!valid) firstInvalid ||= target;
    });
    if (firstInvalid) {
      if (project) refreshProjectCount(projectIsShort());
      setStatus("");
      if (!window.__reduced) {
        form.classList.remove("is-shake");
        void form.offsetWidth;
        form.classList.add("is-shake");
      }
      firstInvalid.focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    const measureUxLead = kind === "contact" && !data.website;
    const payload = {
      kind,
      email: data.email || form.querySelector('[type="email"]')?.value,
      website: data.website || "",
      locale: document.documentElement.lang,
    };
    if (kind === "contact") {
      Object.assign(payload, { name: data.name, help: data.help, link: data.link || "", message: data.message || "" });
      if (measureUxLead) {
        const detail = {};
        window.dispatchEvent(new CustomEvent("vickand:ux-lead-consent", { detail }));
        if (detail.receipt) payload.adsConsent = detail.receipt;
      }
    }
    if (kind === "support") Object.assign(payload, { name: data.name, issue: data.issue, details: data.details });
    if (kind === "waitlist")
      Object.assign(payload, {
        launchConsent: true,
        consentVersion: form.dataset.consentVersion,
      });
    const body = JSON.stringify(payload);
    if (body !== previous) {
      previous = body;
      requestId = crypto.randomUUID();
    }
    sending = true;
    const openedSupportSession = supportSession;
    const controls = [...form.elements].map((control) => ({ control, disabled: control.disabled }));
    controls.forEach(({ control }) => {
      control.disabled = true;
    });
    form.dispatchEvent(new Event("vickand:sending"));
    form.setAttribute("aria-busy", "true");
    if (label && !waitlistEmail) label.textContent = t("Sending…");
    setStatus("");
    let timeout;
    try {
      let requestBody = body;
      if ((waitlistEmail || kind === "contact") && form.dataset.turnstileSitekey) {
        setStatus(t(waitlistEmail ? "Checking for bots…" : "Verifying your request…"));
        const token = await formChallengeToken(form, waitlistEmail ? "release_subscribe" : "ux_contact").catch(() => {
          throw new Error(
            t(
              waitlistEmail
                ? "Bot check failed. Please try again."
                : "Couldn’t verify your request. Please try again or email support@vickand.com.",
            ),
          );
        });
        requestBody = JSON.stringify({ ...payload, turnstileToken: token });
        setStatus("");
      }
      const controller = new AbortController();
      timeout = setTimeout(() => controller.abort(), 20000);
      const response = await fetch("/api/forms", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": requestId },
        body: requestBody,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));
      if ((waitlistEmail || kind === "contact") && result.error === "challenge")
        throw new Error(
          t(
            waitlistEmail
              ? "Bot check failed. Please try again."
              : "Couldn’t verify your request. Please try again or email support@vickand.com.",
          ),
        );
      if (waitlistEmail && result.error === "opted-out")
        throw new Error(t("This address has opted out. Contact support to subscribe again."));
      if (waitlistEmail && !response.ok) throw new Error(t("We couldn’t subscribe you. Please try again."));
      if (!response.ok || result.ok !== true)
        throw new Error(
          response.status === 400
            ? t("Please check your details and try again.")
            : t("Your message was not sent. Please try again or email support@vickand.com."),
        );
      if (openedSupportSession !== supportSession) return;
      if (measureUxLead && result.adsMeasurementRecorded === true) {
        window.dispatchEvent(new CustomEvent("vickand:ux-lead-confirmed", { detail: { requestId, recorded: true } }));
      }
      previous = "";
      requestId = "";
      form.reset();
      if (waitlistEmail) {
        setWaitlistDone(true);
        window.dispatchEvent(new CustomEvent("vickand:release-count", { detail: result }));
        resetTimer = setTimeout(resetWaitlist, 10000);
      } else {
        setMessageDone(true);
      }
    } catch (error) {
      if (openedSupportSession !== supportSession) return;
      if (label) label.textContent = original;
      setStatus(
        error.name === "AbortError" || error instanceof TypeError
          ? t("We could not confirm delivery. Try again; your details are still here.")
          : error.message,
        true,
      );
    } finally {
      clearTimeout(timeout);
      sending = false;
      controls.forEach(({ control, disabled }) => {
        control.disabled = disabled;
      });
      form.removeAttribute("aria-busy");
    }
    if (!form.classList.contains("is-done")) return;
    celebrateSubmission(submit);
    if (supportModal) {
      // Let the same button animation finish before showing the support confirmation.
      resetTimer = setTimeout(
        () => {
          supportModal.classList.add("is-sent");
          supportModal.scrollTop = 0;
          supportModal.querySelector(".sup-ok")?.focus({ preventScroll: true });
        },
        window.__reduced ? 0 : 750,
      );
    }
  });
}
configureForm(document.getElementById("subscribe-form"), "waitlist");
configureForm(document.getElementById("ux-req-form"), "contact");
configureForm(document.getElementById("sup-form"), "support");
