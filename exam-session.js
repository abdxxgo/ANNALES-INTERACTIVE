(() => {
  const returnTo = document.currentScript.dataset.returnTo;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(text, run, className = "sos-exam-button") {
    const control = node("button", text, className);
    control.type = "button";
    control.addEventListener("click", run);
    return control;
  }

  function link(text, className = "sos-exam-link") {
    const anchor = node("a", text, className);
    anchor.href = returnTo;
    return anchor;
  }

  function dialog(id, title) {
    const panel = node("dialog", "", "sos-exam-dialog");
    panel.setAttribute("aria-labelledby", id);
    const heading = node("h2", title);
    heading.id = id;
    panel.append(heading);
    return panel;
  }

  function sectionName(section) {
    return (section ?? "").trim().replace(/^[eé]l[eé]ment\s+d['’][eé]preuve\s*:\s*/i, "");
  }

  function isIndependentQuestion(section) {
    return /^s?qi(?=\s*\d|\b)/i.test(sectionName(section));
  }

  function correctionList(text, optionCount) {
    if (optionCount < 2) return null;
    const verdictPattern = /^(?:\(\s*)?(?:vrai|faux|valide|à cocher|à écarter|neutralisé[e]?|indispensable|inacceptable|contre-indiqué[e]?|oui|non)(?=\s|[.,:;)]|$)/i;
    const candidates = [];
    for (const match of text.matchAll(/([A-Z][.)])\s+(?=\S)/g)) {
      const label = match[1];
      const letter = label[0];
      if (letter.charCodeAt(0) - 65 >= optionCount) continue;
      const before = text.slice(0, match.index);
      const contentStart = match.index + match[0].length;
      const hasVerdict = verdictPattern.test(text.slice(contentStart));
      const startsItem = /(?:^|\n)[^\S\n]*$|[.!?;:·•|]\s*$/.test(before);
      if (startsItem || (hasVerdict && /\s$/.test(before))) {
        candidates.push({ label, letter, start: match.index, contentStart, hasVerdict });
      }
    }
    const verdictLetters = new Set(candidates.filter((item) => item.hasVerdict).map((item) => item.letter));
    const items = candidates.filter(({ letter, hasVerdict }) => hasVerdict || !verdictLetters.has(letter));
    if (new Set(items.map((item) => item.letter)).size < 2) return null;

    const block = node("div");
    const stripDivider = (value) => value.trim().replace(/\s*[·•|]$/, "");
    const intro = stripDivider(text.slice(0, items[0].start));
    if (intro) block.append(node("p", intro));
    const list = node("ul", "", "sos-exam-correction-list");
    list.setAttribute("role", "list");
    items.forEach((item, index) => {
      const line = node("li");
      const content = text.slice(item.contentStart, items[index + 1]?.start ?? text.length);
      line.append(node("strong", item.label + " "), node("span", stripDivider(content)));
      list.append(line);
    });
    block.append(list);
    return block;
  }

  function formatCorrection(text, optionCount) {
    return correctionList(text, optionCount) ?? node("p", text);
  }

  function create({ start, finish, notice }) {
    let mode = null;
    let revealed = false;

    const chooser = dialog("sos-exam-mode-label", "Quand veux-tu voir le corrigé ?");
    if (notice) chooser.append(node("p", notice, "sos-exam-notice"));
    const modeButtons = node("div", "", "sos-exam-modes");

    const confirmExit = dialog("sos-exam-exit-label", "Quitter l’annale ?");
    const exitActions = node("div", "", "sos-exam-dialog-actions");
    const stay = button("Rester", () => confirmExit.close());
    stay.autofocus = true;
    exitActions.append(stay, link("Confirmer et quitter", "sos-exam-button sos-exam-danger"));
    confirmExit.append(node("p", "Tes réponses de cette tentative ne seront pas conservées."), exitActions);

    const toolbar = node("div", "", "sos-exam-toolbar");
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "Actions de l’annale");
    toolbar.hidden = true;
    const quit = button("Quitter", () => confirmExit.showModal());
    const finishButton = button("Terminer et voir le corrigé", finish, "sos-exam-button sos-exam-primary");
    finishButton.hidden = true;
    toolbar.append(quit, finishButton);

    function select(value) {
      mode = value;
      revealed = false;
      document.body.dataset.sosExam = value;
      toolbar.hidden = false;
      finishButton.hidden = true;
      chooser.close();
      start();
    }

    for (const [value, title, description] of [
      ["immediate", "Correction après chaque question", "Vois le corrigé dès que tu valides ta réponse."],
      ["deferred", "Correction à la fin", "Vois ta note et les corrigés à la fin. Tu peux revoir tes réponses aux SQI avant de terminer. Chaque réponse de DP est verrouillée après validation."],
    ]) {
      const choice = button("", () => select(value), "sos-exam-mode");
      choice.append(node("strong", title), node("span", description));
      modeButtons.append(choice);
    }
    chooser.append(modeButtons, link("Retour aux annales"));
    chooser.addEventListener("cancel", (event) => event.preventDefault());
    document.body.append(toolbar, chooser, confirmExit);
    document.body.dataset.sosExam = "choosing";

    return {
      get deferred() { return mode === "deferred"; },
      get withholding() { return mode === "deferred" && !revealed; },
      choose() { chooser.showModal(); },
      setReady(ready) { finishButton.hidden = !ready || mode !== "deferred" || revealed; },
      reveal() {
        revealed = true;
        document.body.dataset.sosExam = "review";
        finishButton.hidden = true;
      },
    };
  }

  function createLegacy({ count, questions = [], grade, reset, getScore }) {
    const saved = new Set();
    let previousIndependent = true;
    const independent = questions.map(({ section, qNumber }, index) => {
      const title = sectionName(section);
      if (title && !/^(?:[eé]preuve\s*:\s*)?DFG3\b/i.test(title)) {
        previousIndependent = isIndependentQuestion(title);
      } else if (Number(qNumber) !== Number(questions[index - 1]?.qNumber) + 1) {
        // Older exports can repeat the exam title inside a dossier with continuous numbering.
        previousIndependent = true;
      }
      return previousIndependent;
    });
    const submitButtons = Array.from({ length: count }, (_, index) => document.getElementById("btn-val-" + index));
    questions.forEach((question, index) => {
      const explanation = document.getElementById("exp-" + index)?.lastElementChild;
      const heading = explanation?.firstElementChild;
      if (heading?.tagName !== "STRONG" || explanation.children.length !== 2 || heading.nextElementSibling?.tagName !== "BR") return;
      const text = [...explanation.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("");
      const formatted = correctionList(text, question.choices?.length ?? 0);
      if (formatted) explanation.replaceChildren(heading, formatted);
    });
    const scoreLabel = document.getElementById("score").parentElement;
    const progress = document.getElementById("progress");
    const result = node("section", "", "sos-exam-result");
    const firstQuestion = document.getElementById("q-0");
    firstQuestion.before(result);
    result.hidden = true;
    scoreLabel.dataset.sosExamScore = "";
    progress.setAttribute("aria-live", "polite");

    const session = create({
      start() {
        for (const validate of submitButtons) {
          if (validate) validate.textContent = "Valider";
        }
        saved.clear();
        reset();
        result.hidden = true;
        result.replaceChildren();
        window.scrollTo({ top: 0 });
      },
      finish() {
        if (!session.withholding || saved.size !== count) return;
        session.reveal();
        submitButtons.forEach((validate, index) => {
          if (validate) validate.textContent = "Réponse enregistrée";
          grade(index, true);
        });
        const heading = node("h2", "Annale terminée");
        heading.tabIndex = -1;
        result.append(heading, node("p", getScore().toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " / " + count + " points"));
        result.hidden = false;
        result.scrollIntoView({ block: "start" });
        heading.focus({ preventScroll: true });
      },
    });

    return {
      choose: session.choose,
      get withholding() { return session.withholding; },
      record(index) {
        if (!session.withholding) return false;
        const editing = saved.has(index);
        const editable = independent[index];
        if (editing && !editable) return true;
        const inputs = document.querySelectorAll(`input[name="q-${index}"], #input-${index}`);
        const validate = submitButtons[index];
        inputs.forEach((input) => { input.disabled = !editing; });
        if (validate) {
          validate.disabled = !editable;
          validate.textContent = editing ? "Valider la modification" : editable ? "Modifier ma réponse" : "Réponse enregistrée";
        }
        if (editing) saved.delete(index);
        else saved.add(index);
        progress.textContent = saved.size;
        session.setReady(saved.size === count);
        return true;
      },
    };
  }

  window.SOSExamSession = { create, createLegacy, isIndependentQuestion, formatCorrection };
})();
