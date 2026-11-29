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

  window.SOSExamSession = { create, createLegacy, isIndependentQuestion };
})();
