"use strict";

window.universityNetworkUI = (() => {
    const panel = customerId("university-network");
    const status = customerId("university-network-status");
    const items = customerId("university-network-items");
    const student = customerId("network-student");
    const company = customerId("network-opportunity");
    const base = "enterprise/university";
    const statuses = {
        applied: ["قُدّم الطلب", "Applied"], assigned: ["أُسندت المهمة", "Assigned"],
        submitted: ["سُلّم العمل", "Submitted"], completed: ["اعتُمد الإنجاز", "Completed"]
    };
    const display = key => statuses[key] ? tr(...statuses[key]) : "";
    async function act(path, body) {
        const session = token;
        if (!session) return;
        try {
            await call(base + path, "POST", body);
            if (session === token) await refresh();
        } catch (error) { if (session === token) status.textContent = error.message; }
    }
    function button(parent, label, callback) {
        const control = document.createElement("button");
        control.type = "button";
        control.textContent = label;
        control.onclick = callback;
        parent.append(" ", control);
    }
    async function refresh() {
        const session = token;
        if (!session) return;
        try {
            const [network, enterprise] = await Promise.all([call(base), call("enterprise")]);
            if (session !== token) return;
            const verified = enterprise.company?.status === "verified";
            const listings = verified ? await call(base + "/opportunities") : [];
            if (session !== token) return;
            status.textContent = tr("المهام المعتمدة", "Completed tasks") + " · " + network.completed;
            student.hidden = false;
            company.hidden = !verified;
            if (network.student) for (const key of ["university", "major", "country", "skills"]) {
                student.elements.namedItem(key).value = key === "skills" ? network.student.skills.join(", ") : network.student[key];
            }
            items.replaceChildren();
            for (const task of network.opportunities) {
                const item = document.createElement("li");
                item.textContent = [task.title, task.brief, task.skill, display(task.status),
                    task.skillMatch ? tr("مهارة مطابقة", "Skill match") : ""].filter(Boolean).join(" · ");
                const path = "/opportunities/" + task.id;
                if (!task.status) button(item, tr("التقديم", "Apply"), () => act(path + "/apply", {}));
                if (task.status === "assigned") {
                    const input = document.createElement("textarea");
                    input.maxLength = 4000;
                    input.setAttribute("aria-label", tr("نص التسليم", "Submission"));
                    item.append(input);
                    button(item, tr("سلّم العمل", "Submit work"), () => act(path + "/submit", { submission: input.value }));
                }
                items.append(item);
            }
            for (const task of listings) {
                const item = document.createElement("li");
                item.textContent = task.title;
                for (const applicant of task.applicants) {
                    const row = document.createElement("p");
                    row.textContent = [applicant.university, applicant.major, applicant.skills.join(", "), display(applicant.status),
                        applicant.submission].filter(Boolean).join(" · ");
                    const path = "/opportunities/" + task.id;
                    if (applicant.status === "applied" && !task.applicants.some(candidate => candidate.status !== "applied"))
                        button(row, tr("إسناد", "Assign"), () => act(path + "/assign", { candidate: applicant.candidate }));
                    if (applicant.status === "submitted")
                        button(row, tr("اعتماد", "Accept"), () => act(path + "/complete", { candidate: applicant.candidate }));
                    item.append(row);
                }
                items.append(item);
            }
        } catch (error) { if (session === token) status.textContent = error.message; }
    }
    customerId("university-network-refresh").onclick = refresh;
    panel.ontoggle = () => { if (panel.open) void refresh(); };
    student.onsubmit = event => {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(student));
        body.skills = body.skills.split(/[,،]/).map(skill => skill.trim()).filter(Boolean);
        void act("/student", body);
    };
    company.onsubmit = event => {
        event.preventDefault();
        void act("/opportunities", Object.fromEntries(new FormData(company)));
    };
    return { refreshIfOpen() { if (panel.open) void refresh(); }, clear() {
        panel.open = false;
        student.reset();
        company.reset();
        student.hidden = true;
        company.hidden = true;
        status.replaceChildren();
        items.replaceChildren();
    } };
})();
