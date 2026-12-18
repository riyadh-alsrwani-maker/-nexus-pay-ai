"use strict";

const operations = (() => {
    const panel = element("owner-operations");
    const status = element("university-status");
    const list = element("university-project-list");
    const paperOutput = element("paper-result");

    async function university(path = "", body) {
        const session = token;
        if (!session) return;
        try {
            if (body) await request("university/" + path, { body });
            const [result, promotions] = await Promise.all([request("university"), request("university/promotions")]);
            if (token !== session) return;
            const tracks = panel.querySelector('select[name="track"]');
            const previousTrack = tracks.value;
            tracks.replaceChildren(...Object.entries(result.trainingTracks ?? {}).map(([id, track]) => new Option(track.label, id)));
            if (Object.hasOwn(result.trainingTracks ?? {}, previousTrack)) tracks.value = previousTrack;
            const students = element("university-students");
            const previousStudent = students.value;
            const professors = result.agents.filter(item => item.role === "professor");
            const reviewer = panel.querySelector('select[name="professor"]');
            const previousReviewer = reviewer.value;
            students.replaceChildren(new Option("اختر طالباً", ""), ...result.agents.filter(item => item.role === "student")
                .map(item => new Option(item.name ?? item.agent, item.agent)));
            if ([...students.options].some(option => option.value === previousStudent)) students.value = previousStudent;
            reviewer.replaceChildren(new Option("اختر مراجعاً", ""), ...professors.map(item => new Option(item.name ?? item.agent, item.agent)));
            if (professors.some(item => item.agent === previousReviewer)) reviewer.value = previousReviewer;
            const studentCount = students.options.length - 1;
            status.textContent = studentCount ? "الطلاب المسجّلون: " + studentCount : "لا يوجد طلاب مسجّلون بعد.";
            const courses = panel.querySelector('select[name="course"]');
            const preview = element("university-lesson-preview");
            let preferred = panel.dataset.lesson || courses.value;
            delete panel.dataset.lesson;
            function selectCourses() {
                const student = result.agents.find(item => item.agent === students.value);
                const allowed = student?.track ? result.trainingTracks?.[student.track]?.courses ?? [] : Object.keys(result.courses);
                const assigned = professors.find(item => item.agent === student?.professor);
                const manual = Boolean(student && !student.professor);
                element("university-reviewer-field").hidden = !manual;
                reviewer.disabled = !manual;
                reviewer.required = manual;
                element("university-assigned-professor").textContent = assigned ? "الأستاذ المعيّن: " + (assigned.name ?? assigned.agent) : "";
                courses.replaceChildren(new Option(student ? "اختر مقرراً" : "اختر طالباً لعرض مقرراته", ""), ...allowed
                    .filter(id => student && Object.hasOwn(result.courses, id))
                    .map(id => new Option(result.courses[id].title, id)));
                if (student && [...courses.options].some(option => option.value === preferred)) {
                    courses.value = preferred;
                    preferred = "";
                }
                showLesson();
            }
            function showLesson() {
                const lesson = result.courses[courses.value];
                preview.textContent = lesson ? lesson.objective + " " + lesson.checkpoint : "";
                for (const reference of lesson?.references ?? []) {
                    if (!reference.url.startsWith("https://")) continue;
                    const link = document.createElement("a");
                    link.href = reference.url;
                    link.target = "_blank";
                    link.rel = "noopener noreferrer";
                    link.textContent = reference.title;
                    preview.append(document.createElement("br"), link);
                }
            }
            students.onchange = selectCourses;
            courses.onchange = showLesson;
            selectCourses();
            const ranks = promotions.agents.map(agent => {
                const row = document.createElement("li");
                row.textContent = agent.agent + " · " + agent.rank;
                const labels = { evidence_review: "مراجعة الأدلة", specialist_plan: "خطة تخصصية", team_review: "مراجعة عمل الفريق",
                    portfolio_review: "مراجعة مجموعة المشاريع", strategy_review: "مراجعة الاستراتيجية", benchmark_design: "تصميم اختبار معياري" };
                for (const responsibility of agent.responsibilities) {
                    const assignment = promotions.assignments.find(item => item.agent === agent.agent && item.responsibility === responsibility);
                    if (assignment?.execution) {
                        const result = document.createElement("p");
                        result.textContent = [labels[responsibility], assignment.execution.status, assignment.execution.text].filter(Boolean).join(" · ");
                        row.append(result);
                        continue;
                    }
                    const button = document.createElement("button");
                    button.type = "button";
                    button.textContent = "اعتماد وتشغيل " + labels[responsibility];
                    button.onclick = () => university("promotions/assignments", { agent: agent.agent, responsibility, approved: true });
                    row.append(" ", button);
                }
                return row;
            });
            element("ai-promotion-history").replaceChildren(...ranks, ...promotions.history.map(event => {
                const row = document.createElement("li");
                row.textContent = [event.agent, event.fromRank, event.toRank].join(" · ");
                return row;
            }));
            list.replaceChildren(...result.projects.map(project => {
                const item = document.createElement("li");
                item.textContent = [project.id, project.student, project.course, project.status, project.execution?.status].filter(Boolean).join(" · ");
                if (project.execution?.text) {
                    const proposal = document.createElement("p");
                    proposal.textContent = project.execution.text;
                    item.append(proposal);
                }
                if (project.paperReview) {
                    const detail = document.createElement("p");
                    const usd = new Intl.NumberFormat("ar", { style: "currency", currency: "USD" });
                    const percent = new Intl.NumberFormat("ar", { style: "percent", maximumFractionDigits: 2 });
                    detail.textContent = project.paperReview.indicatorVersion + " · " + project.paperReview.trials.map(
                        trial => trial.start.slice(0, 10) + "–" + trial.end.slice(0, 10) +
                            " · الختامي " + usd.format(trial.endingEquityUsd) + " · التراجع " + percent.format(trial.maxDrawdown)
                    ).join(" | ");
                    item.append(detail);
                }
                if (project.status === "assigned" && project.execution?.status === "completed") {
                    let evidenceInput;
                    if (project.course === "paper_progression") {
                        const label = document.createElement("label");
                        label.textContent = "أدلة التجربتين الورقيتين في فترتين منفصلتين (JSON)";
                        evidenceInput = document.createElement("textarea");
                        evidenceInput.rows = 5;
                        evidenceInput.dir = "ltr";
                        evidenceInput.placeholder = '{"indicatorVersion":"demo-v1","trials":[[{"time":"2025-01-01T00:00:00Z","equityUsd":100},...],[...]]}';
                        label.append(evidenceInput);
                        item.append(label);
                    }
                    for (const [label, approved] of [["اعتماد", true], ["رفض", false]]) {
                        const button = document.createElement("button");
                        button.textContent = label;
                        button.onclick = () => {
                            let paperEvidence;
                            if (approved && evidenceInput) {
                                try { paperEvidence = JSON.parse(evidenceInput.value); }
                                catch {
                                    status.textContent = "أدخل أدلة التجربتين بصيغة JSON صحيحة.";
                                    evidenceInput.focus();
                                    return;
                                }
                            }
                            university("projects/" + project.id + "/review", { professor: project.professor, approved, paperEvidence });
                        };
                        item.append(" ", button);
                    }
                }
                if (project.status === "approved" && result.agents.some(agent => agent.agent === project.student && agent.rank === "trainee")) {
                    const button = document.createElement("button");
                    button.textContent = "تسجيل التخرج";
                    button.onclick = () => university("graduate", { projectId: project.id });
                    item.append(" ", button);
                }
                if (project.status === "approved" && !promotions.history.some(event => event.projectId === project.id)) {
                    const evidence = document.createElement("form");
                    for (const criterion of promotions.criteria) {
                        const label = document.createElement("label");
                        label.textContent = criterion + " ";
                        const input = document.createElement("input");
                        input.type = "number";
                        input.min = "0";
                        input.max = "100";
                        input.required = true;
                        input.name = criterion;
                        label.append(input);
                        evidence.append(label);
                    }
                    const submit = document.createElement("button");
                    submit.textContent = "سجّل تقييم الترقية";
                    evidence.append(submit);
                    evidence.onsubmit = event => {
                        event.preventDefault();
                        const scores = Object.fromEntries([...new FormData(evidence)].map(([key, value]) => [key, Number(value)]));
                        void university("promotions/evidence", { projectId: project.id, scores });
                    };
                    item.append(evidence);
                }
                return item;
            }));
        } catch (error) { if (token === session) status.textContent = error.message; }
    }
    element("university-refresh").onclick = () => university();
    panel.ontoggle = () => { if (panel.open) void university(); };
    for (const form of panel.querySelectorAll("[data-university]")) {
        form.onsubmit = event => {
            event.preventDefault();
            void university(form.dataset.university, Object.fromEntries(new FormData(form)));
        };
    }
    const paper = element("paper-copy-form");
    paper.onsubmit = async event => {
        event.preventDefault();
        const session = token;
        const body = Object.fromEntries(new FormData(paper));
        for (const key of Object.keys(body)) if (key !== "side") body[key] = Number(body[key]);
        try {
            const result = await request("paper-copy", { body });
            if (session !== token) return;
            const format = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 6 });
            const risk = format.format(100 * result.capitalAtRisk);
            paperOutput.textContent = "ربح/خسارة افتراضية قبل التكاليف " + format.format(result.estimatedPnlBeforeCosts) +
                " · قيمة المركز " + format.format(result.notional) + " · المخاطرة عند الوقف " + risk +
                "% · الحد التعليمي " + (result.riskLimitPassed ? "مستوفى" : "متجاوز");
        } catch (error) { if (session === token) paperOutput.textContent = error.message; }
    };
    return { clear() {
        panel.open = false;
        for (const form of panel.querySelectorAll("form")) form.reset();
        paper.reset();
        element("university-students").replaceChildren(new Option("اختر طالباً", ""));
        element("university-assigned-professor").replaceChildren();
        panel.querySelector('select[name="professor"]').replaceChildren();
        for (const node of [status, list, paperOutput, element("ai-promotion-history"), element("university-lesson-preview")]) node.replaceChildren();
    } };
})();
