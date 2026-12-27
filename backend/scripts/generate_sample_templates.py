"""Generate 5 professionally formatted DOCX sample contract templates for Clausen.

Run inside backend container:
    python scripts/generate_sample_templates.py
"""

from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor

OUT_DIR = Path(__file__).resolve().parent.parent / "sample_templates"

INK = RGBColor(0x1F, 0x1E, 0x1C)
MUTED = RGBColor(0x5C, 0x58, 0x52)
ACCENT_HEX = "262422"
SUBTLE_BG = "F4F2EE"
BORDER_HEX = "D8D4CC"
NOTICE_BG = "F7F4EC"
NOTICE_BORDER = "C7B894"

DISCLAIMER = (
    "SAMPLE TEMPLATE NOTICE: This document is a sample template provided for testing and "
    "drafting convenience inside Clausen. It does not constitute legal advice and is not "
    "ready for execution. Have qualified legal counsel review and adapt all terms to your "
    "specific transaction and applicable jurisdiction before signing."
)


def _set_cell_bg(cell, hex_color: str) -> None:
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def _set_cell_margins(cell, top=90, bottom=90, left=130, right=130) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def _set_table_borders(table, color: str = BORDER_HEX, sz: str = "4") -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f"<w:tblBorders {nsdecls('w')}>"
        f'<w:top w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideH w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideV w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        "</w:tblBorders>"
    )
    tblPr.append(borders)


def _remove_table_borders(table) -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f"<w:tblBorders {nsdecls('w')}>"
        '<w:top w:val="none"/><w:bottom w:val="none"/>'
        '<w:left w:val="none"/><w:right w:val="none"/>'
        '<w:insideH w:val="none"/><w:insideV w:val="none"/>'
        "</w:tblBorders>"
    )
    tblPr.append(borders)


def _add_bottom_border(paragraph, color: str = ACCENT_HEX, sz: str = "12") -> None:
    pPr = paragraph._p.get_or_add_pPr()
    pBdr = parse_xml(
        f"<w:pBdr {nsdecls('w')}>"
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="4" w:color="{color}"/>'
        "</w:pBdr>"
    )
    pPr.append(pBdr)


def _new_doc(title: str, subtitle: str) -> Document:
    doc = Document()
    for section in doc.sections:
        section.top_margin = Inches(0.8)
        section.bottom_margin = Inches(0.8)
        section.left_margin = Inches(0.85)
        section.right_margin = Inches(0.85)

        hdr = section.header.paragraphs[0]
        hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r = hdr.add_run(f"{title.upper()}  |  SAMPLE TEMPLATE")
        r.font.name = "Calibri"
        r.font.size = Pt(8.5)
        r.font.color.rgb = MUTED

        ftr = section.footer.paragraphs[0]
        ftr.alignment = WD_ALIGN_PARAGRAPH.CENTER
        fr = ftr.add_run(
            "Sample template for Clausen testing — legal review required before execution."
        )
        fr.font.name = "Calibri"
        fr.font.size = Pt(8)
        fr.font.color.rgb = MUTED

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10)
    normal.font.color.rgb = INK

    eyebrow = doc.add_paragraph()
    eyebrow.paragraph_format.space_before = Pt(0)
    eyebrow.paragraph_format.space_after = Pt(2)
    er = eyebrow.add_run("CLAUSEN  •  SAMPLE CONTRACT TEMPLATE")
    er.font.name = "Calibri"
    er.font.size = Pt(8.5)
    er.font.bold = True
    er.font.color.rgb = MUTED

    h = doc.add_paragraph()
    h.paragraph_format.space_before = Pt(0)
    h.paragraph_format.space_after = Pt(4)
    hr = h.add_run(title)
    hr.font.name = "Calibri"
    hr.font.size = Pt(20)
    hr.font.bold = True
    hr.font.color.rgb = INK
    _add_bottom_border(h, ACCENT_HEX, "14")

    sub = doc.add_paragraph()
    sub.paragraph_format.space_before = Pt(4)
    sub.paragraph_format.space_after = Pt(10)
    sr = sub.add_run(subtitle)
    sr.font.name = "Calibri"
    sr.font.size = Pt(10)
    sr.font.color.rgb = MUTED

    # Disclaimer callout box
    nt = doc.add_table(rows=1, cols=1)
    nt.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(nt, NOTICE_BORDER, "6")
    cell = nt.cell(0, 0)
    _set_cell_bg(cell, NOTICE_BG)
    _set_cell_margins(cell, 90, 90, 140, 140)
    np = cell.paragraphs[0]
    np.paragraph_format.space_after = Pt(0)
    nr = np.add_run(DISCLAIMER)
    nr.font.name = "Calibri"
    nr.font.size = Pt(8.5)
    nr.font.italic = True
    nr.font.color.rgb = MUTED

    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(6)
    return doc


def _add_kv_table(doc: Document, rows: list[tuple[str, str]]) -> None:
    table = doc.add_table(rows=len(rows), cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(table)
    for i, (label, value) in enumerate(rows):
        c0, c1 = table.cell(i, 0), table.cell(i, 1)
        c0.width = Inches(2.2)
        c1.width = Inches(4.6)
        _set_cell_bg(c0, SUBTLE_BG)
        _set_cell_margins(c0, 75, 75, 110, 110)
        _set_cell_margins(c1, 75, 75, 110, 110)
        p0 = c0.paragraphs[0]
        p0.paragraph_format.space_after = Pt(0)
        r0 = p0.add_run(label)
        r0.bold = True
        r0.font.size = Pt(9.5)
        r0.font.color.rgb = INK
        p1 = c1.paragraphs[0]
        p1.paragraph_format.space_after = Pt(0)
        r1 = p1.add_run(value)
        r1.font.size = Pt(9.5)
        r1.font.color.rgb = INK
    doc.add_paragraph().paragraph_format.space_after = Pt(4)


def _add_grid_table(doc: Document, headers: list[str], rows: list[list[str]]) -> None:
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(table)
    for j, h in enumerate(headers):
        cell = table.cell(0, j)
        _set_cell_bg(cell, SUBTLE_BG)
        _set_cell_margins(cell, 80, 80, 100, 100)
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(h)
        r.bold = True
        r.font.size = Pt(9)
    for i, row in enumerate(rows, start=1):
        for j, val in enumerate(row):
            cell = table.cell(i, j)
            _set_cell_margins(cell, 75, 75, 100, 100)
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            r = p.add_run(val)
            r.font.size = Pt(9)
    doc.add_paragraph().paragraph_format.space_after = Pt(4)


def _sec(doc: Document, number: str, heading: str, *paragraphs: str) -> None:
    hp = doc.add_paragraph()
    hp.paragraph_format.space_before = Pt(10)
    hp.paragraph_format.space_after = Pt(3)
    hp.paragraph_format.keep_with_next = True
    hr = hp.add_run(f"{number}. {heading}")
    hr.bold = True
    hr.font.size = Pt(11.5)
    hr.font.color.rgb = INK
    for text in paragraphs:
        p = doc.add_paragraph(text)
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(5)
        p.paragraph_format.line_spacing = 1.15


def _add_signatures(
    doc: Document, left_party: str, right_party: str, right_sig_name: str = "{{signatory_name}}"
) -> None:
    hp = doc.add_paragraph()
    hp.paragraph_format.space_before = Pt(14)
    hp.paragraph_format.space_after = Pt(4)
    hp.paragraph_format.keep_with_next = True
    hr = hp.add_run("SIGNATURES")
    hr.bold = True
    hr.font.size = Pt(11)
    hr.font.color.rgb = INK
    _add_bottom_border(hp, BORDER_HEX, "6")

    p = doc.add_paragraph(
        "IN WITNESS WHEREOF, the Parties have caused this Agreement to be executed by their duly "
        "authorized representatives as of the Effective Date."
    )
    p.paragraph_format.space_after = Pt(10)
    p.paragraph_format.keep_with_next = True

    t = doc.add_table(rows=1, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    _remove_table_borders(t)
    blocks = [
        (left_party, "{{party_signatory_name}}", "{{party_signatory_title}}"),
        (right_party, right_sig_name, "{{counterparty_signatory_title}}"),
    ]
    for idx, (org, sig, title) in enumerate(blocks):
        c = t.cell(0, idx)
        _set_cell_margins(c, 60, 60, 40 if idx == 0 else 180, 180 if idx == 0 else 40)
        cp = c.paragraphs[0]
        cp.paragraph_format.space_after = Pt(2)
        cr = cp.add_run(org)
        cr.bold = True
        cr.font.size = Pt(10)
        for line in (
            "Signature: ____________________________",
            f"Name: {sig}",
            f"Title: {title}",
            "Date: {{effective_date}}",
        ):
            lp = c.add_paragraph(line)
            lp.paragraph_format.space_before = Pt(10 if "Signature" in line else 3)
            lp.paragraph_format.space_after = Pt(2)
            lp.runs[0].font.size = Pt(9.5)


def build_nda() -> Path:
    doc = _new_doc(
        "Mutual Non Disclosure Agreement",
        "Agreement Reference: {{contract_title}}  •  Effective Date: {{effective_date}}",
    )
    _add_kv_table(
        doc,
        [
            ("Disclosing / Party A", "{{provider_legal_name}}"),
            ("Receiving / Party B", "{{client_legal_name}}"),
            ("Effective Date", "{{effective_date}}"),
            ("Expiration Date", "{{expiry_date}}"),
            ("Permitted Purpose", "{{permitted_purpose}}"),
            ("Confidentiality Term", "{{confidentiality_term}}"),
            ("Governing Law", "{{governing_law}}"),
        ],
    )
    _sec(
        doc,
        "1",
        "Parties and Disclosing / Receiving Roles",
        'This Mutual Non Disclosure Agreement (the "Agreement") is entered into between '
        '{{provider_legal_name}} and {{client_legal_name}} (each a "Party" and together '
        'the "Parties"). Each Party may act as either a Disclosing Party or a Receiving Party '
        "with respect to Confidential Information shared under this Agreement.",
    )
    _sec(
        doc,
        "2",
        "Confidential Information",
        '"Confidential Information" means any non public business, technical, financial, '
        "product, pricing, customer, security, or legal information disclosed in written, oral, "
        "or electronic form that is designated as confidential or reasonably should be understood "
        "to be confidential given the nature of the information and circumstances of disclosure.",
    )
    _sec(
        doc,
        "3",
        "Permitted Purpose",
        "The Receiving Party may use Confidential Information solely for the following permitted "
        "purpose: {{permitted_purpose}}. No other use, reproduction, or commercial exploitation "
        "is permitted without prior written consent from the Disclosing Party.",
    )
    _sec(
        doc,
        "4",
        "Confidentiality Obligations",
        "The Receiving Party shall protect Confidential Information using at least the same "
        "degree of care it uses to protect its own confidential information of similar nature, "
        "and no less than reasonable care. Access shall be restricted to employees, contractors, "
        "and advisors with a strict need to know who are bound by comparable written obligations.",
    )
    _sec(
        doc,
        "5",
        "Exclusions",
        "Confidential Information does not include information that: (a) is or becomes publicly "
        "available without breach of this Agreement; (b) was lawfully known to the Receiving "
        "Party prior to disclosure; (c) is lawfully received from a third party without "
        "confidentiality restriction; or (d) is independently developed without use of or "
        "reference to the Disclosing Party's Confidential Information.",
    )
    _sec(
        doc,
        "6",
        "Disclosure Required by Law",
        "If the Receiving Party is legally compelled by subpoena, court order, or regulatory "
        "authority to disclose Confidential Information, it shall provide prompt prior written "
        "notice (where legally permitted) and disclose only the minimum portion required by law.",
    )
    _sec(
        doc,
        "7",
        "Duration and Survival",
        "This Agreement commences on {{effective_date}} and expires on {{expiry_date}}, unless "
        "terminated earlier by either Party upon 30 days' written notice. Confidentiality "
        "obligations survive for {{confidentiality_term}} following termination or expiration.",
    )
    _sec(
        doc,
        "8",
        "Return or Destruction of Information",
        "Upon written request or termination of this Agreement, the Receiving Party shall "
        "promptly return or securely destroy all Confidential Information in its possession, "
        "except for archival copies retained strictly for legal compliance or automated backups.",
    )
    _sec(
        doc,
        "9",
        "Governing Law",
        "This Agreement shall be governed by and construed in accordance with the laws of "
        "{{governing_law}}, without regard to conflict of law principles.",
    )
    _add_signatures(doc, "{{provider_legal_name}}", "{{client_legal_name}}")
    path = OUT_DIR / "01_mutual_nda_sample.docx"
    doc.save(path)
    return path


def build_msa() -> Path:
    doc = _new_doc(
        "Master Services Agreement",
        "{{contract_title}}  •  Effective Date: {{effective_date}}",
    )
    _add_kv_table(
        doc,
        [
            ("Service Provider", "{{provider_legal_name}}"),
            ("Client", "{{client_legal_name}}"),
            ("Effective Date", "{{effective_date}}"),
            ("Expiry Date", "{{expiry_date}}"),
            ("Estimated Annual Value", "{{currency}} {{contract_value}}"),
            ("Payment Terms", "{{payment_terms}}"),
            ("Governing Law", "{{governing_law}}"),
        ],
    )
    _sec(
        doc,
        "1",
        "Scope of Services",
        '{{provider_legal_name}} ("Provider") agrees to perform professional services for '
        '{{client_legal_name}} ("Client") as described in mutually executed Statements of '
        'Work ("SOWs"). Primary scope overview: {{scope_summary}}.',
    )
    _sec(
        doc,
        "2",
        "Responsibilities of the Parties",
        "Provider shall furnish qualified personnel, perform services in a professional and "
        "workmanlike manner, and follow applicable industry standards. Client shall provide "
        "timely access to required systems, personnel, decisions, and accurate information.",
    )
    _sec(
        doc,
        "3",
        "Fees, Invoicing, and Payment Terms",
        "Client shall pay Provider fees stated in each SOW, with an initial reference value of "
        "{{currency}} {{contract_value}}. Provider will invoice monthly or upon milestone "
        "completion. Undisputed invoices are payable under terms: {{payment_terms}}. Amounts "
        "are exclusive of applicable sales, VAT, or GST taxes.",
    )
    _sec(
        doc,
        "4",
        "Confidentiality",
        "Each Party shall keep the other Party's non public information strictly confidential "
        "and use it solely to perform obligations or exercise rights under this Agreement.",
    )
    _sec(
        doc,
        "5",
        "Intellectual Property",
        "Each Party retains sole ownership of its pre existing intellectual property. Upon full "
        "payment of applicable fees, Client receives ownership or a perpetual license to custom "
        "deliverables as specifically designated in the governing SOW.",
    )
    _sec(
        doc,
        "6",
        "Warranties",
        "Provider warrants that all services will conform materially to specifications in the "
        "relevant SOW. Except as expressly stated, all other implied warranties are disclaimed "
        "to the fullest extent permitted by law.",
    )
    _sec(
        doc,
        "7",
        "Indemnification",
        "Each Party shall defend, indemnify, and hold harmless the other Party against third "
        "party claims alleging that materials supplied by the indemnifying Party infringe valid "
        "intellectual property rights, or arising from gross negligence or willful misconduct.",
    )
    _sec(
        doc,
        "8",
        "Limitation of Liability",
        "Except for excluded claims (confidentiality breach, IP indemnification, or willful "
        "misconduct), neither Party shall be liable for indirect, incidental, or consequential "
        "damages. Aggregate liability is capped at {{liability_cap}}.",
    )
    _sec(
        doc,
        "9",
        "Term and Termination",
        "This Agreement runs from {{effective_date}} until {{expiry_date}}. Either Party may "
        "terminate for material breach uncured after 30 days' written notice, or for convenience "
        "upon 60 days' prior written notice (subject to payment for services performed to date).",
    )
    _sec(
        doc,
        "10",
        "Dispute Resolution and Governing Law",
        "The Parties shall first attempt good faith executive resolution within 20 business days "
        "before commencing formal proceedings. This Agreement is governed by the laws of "
        "{{governing_law}}.",
    )
    _add_signatures(doc, "{{provider_legal_name}}", "{{client_legal_name}}")
    path = OUT_DIR / "02_master_services_agreement_sample.docx"
    doc.save(path)
    return path


def build_software_dev() -> Path:
    doc = _new_doc(
        "Software Development Agreement",
        "{{contract_title}}  •  Project Delivery & Source Code Terms",
    )
    _add_kv_table(
        doc,
        [
            ("Client", "{{client_legal_name}}"),
            ("Developer", "{{provider_legal_name}}"),
            ("Effective Date", "{{effective_date}}"),
            ("Target Completion", "{{expiry_date}}"),
            ("Total Project Fee", "{{currency}} {{contract_value}}"),
            ("Payment Terms", "{{payment_terms}}"),
            ("Governing Law", "{{governing_law}}"),
        ],
    )
    _sec(
        doc,
        "1",
        "Project Scope and Deliverables",
        '{{provider_legal_name}} ("Developer") shall design, build, test, and deliver the '
        'software solution described below for {{client_legal_name}} ("Client"): '
        "{{project_scope}}.",
    )
    _add_grid_table(
        doc,
        ["Milestone", "Deliverable Summary", "Target Date", "Fee Allocation"],
        [
            ["M1 — Discovery", "Architecture spec & UI wireframes", "{{milestone_1_date}}", "25%"],
            [
                "M2 — Core Build",
                "Working application & API integration",
                "{{milestone_2_date}}",
                "45%",
            ],
            ["M3 — Launch", "QA sign off, docs & source handover", "{{expiry_date}}", "30%"],
        ],
    )
    _sec(
        doc,
        "2",
        "Acceptance Criteria",
        "Client shall have 10 business days after delivery of each milestone to verify material "
        "conformance against written specifications. If defects are reported in writing, Developer "
        "shall remediate them promptly at no additional charge and resubmit for retesting.",
    )
    _sec(
        doc,
        "3",
        "Change Requests",
        "Any modification affecting scope, timeline, or budget must be documented in a written "
        "change request signed by authorized representatives of both Parties before work begins.",
    )
    _sec(
        doc,
        "4",
        "Payment Schedule",
        "Total compensation is {{currency}} {{contract_value}}, invoiced upon milestone "
        "acceptance according to the table above and payable under {{payment_terms}}.",
    )
    _sec(
        doc,
        "5",
        "Source Code Ownership and Intellectual Property",
        "Upon full payment for the applicable deliverable, Developer assigns to Client all "
        "right, title, and interest in custom source code, documentation, and work product. "
        "Open source dependencies and pre existing libraries remain licensed under their "
        "respective terms as disclosed in writing.",
    )
    _sec(
        doc,
        "6",
        "Confidentiality",
        "All source code, architecture documents, credentials, and commercial records exchanged "
        "during the engagement remain strictly confidential and may not be disclosed to third "
        "parties without written authorization.",
    )
    _sec(
        doc,
        "7",
        "Maintenance and Support",
        "Following final acceptance, Developer provides warranty defect correction for "
        "{{warranty_period}}. Ongoing enhancements or SLA support may be governed by a "
        "separate support schedule.",
    )
    _sec(
        doc,
        "8",
        "Termination and Governing Law",
        "Either Party may terminate for uncured material breach on 30 days' written notice. "
        "Upon termination, Developer shall deliver all paid work in progress. Governed by "
        "the laws of {{governing_law}}.",
    )
    _add_signatures(doc, "{{provider_legal_name}}", "{{client_legal_name}}")
    path = OUT_DIR / "03_software_development_agreement_sample.docx"
    doc.save(path)
    return path


def build_saas() -> Path:
    doc = _new_doc(
        "SaaS Subscription Agreement",
        "{{contract_title}}  •  Plan: {{subscription_plan}}",
    )
    _add_kv_table(
        doc,
        [
            ("SaaS Provider", "{{provider_legal_name}}"),
            ("Customer", "{{client_legal_name}}"),
            ("Subscription Plan", "{{subscription_plan}}"),
            ("Subscription Start", "{{effective_date}}"),
            ("Subscription End", "{{expiry_date}}"),
            ("Subscription Fee", "{{currency}} {{contract_value}}"),
            ("Payment Terms", "{{payment_terms}}"),
            ("Service Availability Target", "{{sla_uptime}}"),
            ("Renewal Terms", "{{renewal_terms}}"),
            ("Governing Law", "{{governing_law}}"),
        ],
    )
    _sec(
        doc,
        "1",
        "Subscription Grant and Plan",
        "Subject to timely payment and compliance with this Agreement, {{provider_legal_name}} "
        "grants {{client_legal_name}} a non exclusive, non transferable right to access and use "
        "the hosted software service under the {{subscription_plan}} plan during the term.",
    )
    _sec(
        doc,
        "2",
        "Subscription Period, Pricing, and Renewal",
        "The initial subscription runs from {{effective_date}} through {{expiry_date}} at "
        "{{currency}} {{contract_value}} per billing period, payable under {{payment_terms}}. "
        "Renewal behavior: {{renewal_terms}}.",
    )
    _sec(
        doc,
        "3",
        "Service Availability",
        "Provider targets {{sla_uptime}} monthly service availability, excluding scheduled "
        "maintenance notified in advance and force majeure events.",
    )
    _sec(
        doc,
        "4",
        "Acceptable Use",
        "Customer shall not use the service to transmit unlawful or malicious content, attempt "
        "unauthorized access to other tenants, bypass usage limits, or reverse engineer the "
        "underlying platform.",
    )
    _sec(
        doc,
        "5",
        "Customer Data, Data Protection, and Security",
        "Customer retains all ownership rights to data uploaded to the service. Provider shall "
        "process Customer Data solely to deliver the service, maintain administrative, technical, "
        "and physical safeguards, encrypt data in transit and at rest, and comply with applicable "
        "data protection laws.",
    )
    _sec(
        doc,
        "6",
        "Service Suspension and Termination",
        "Provider may temporarily suspend access if an invoice remains materially overdue after "
        "written notice or where necessary to prevent active security harm. Either Party may "
        "terminate for uncured material breach upon 30 days' written notice. Upon termination, "
        "Customer may export its data for 30 days prior to scheduled deletion.",
    )
    _sec(
        doc,
        "7",
        "Governing Law",
        "This Agreement is governed by the laws of {{governing_law}}.",
    )
    _add_signatures(doc, "{{provider_legal_name}}", "{{client_legal_name}}")
    path = OUT_DIR / "04_saas_subscription_agreement_sample.docx"
    doc.save(path)
    return path


def build_sow() -> Path:
    doc = _new_doc(
        "Statement of Work",
        "{{contract_title}}  •  Parent Agreement: {{parent_agreement_ref}}",
    )
    _add_kv_table(
        doc,
        [
            ("Parent Agreement Reference", "{{parent_agreement_ref}}"),
            ("Client", "{{client_legal_name}}"),
            ("Service Provider", "{{provider_legal_name}}"),
            ("Start Date", "{{effective_date}}"),
            ("End Date", "{{expiry_date}}"),
            ("Total SOW Fees", "{{currency}} {{contract_value}}"),
            ("Payment Terms", "{{payment_terms}}"),
            ("Governing Law", "{{governing_law}}"),
        ],
    )
    _sec(
        doc,
        "1",
        "Purpose and Project Objectives",
        'This Statement of Work ("SOW") is issued pursuant to and governed by the parent '
        "agreement referenced above ({{parent_agreement_ref}}). "
        "Objectives: {{project_objectives}}.",
    )
    _sec(
        doc,
        "2",
        "Scope and Deliverables",
        "Provider shall deliver the following in scope items for Client within the stated "
        "timeline:",
    )
    _add_grid_table(
        doc,
        ["Phase / Milestone", "Key Deliverables", "Owner", "Target Date"],
        [
            [
                "Phase 1 — Kickoff",
                "Project plan & requirements sign off",
                "{{provider_legal_name}}",
                "{{effective_date}}",
            ],
            [
                "Phase 2 — Execution",
                "{{key_deliverables}}",
                "{{provider_legal_name}}",
                "{{milestone_date}}",
            ],
            [
                "Phase 3 — Handover",
                "Final acceptance & completion report",
                "Joint",
                "{{expiry_date}}",
            ],
        ],
    )
    _sec(
        doc,
        "3",
        "Resource Responsibilities",
        "Provider supplies project leadership and execution specialists. Client designates a "
        "single point of contact ({{client_contact_name}}) to coordinate stakeholder reviews, "
        "approvals, and timely feedback within 5 business days.",
    )
    _sec(
        doc,
        "4",
        "Fees and Acceptance Criteria",
        "Total fees for this SOW are {{currency}} {{contract_value}}, payable under "
        "{{payment_terms}}. Deliverables are accepted when they satisfy written functional "
        "criteria agreed in writing prior to each phase review.",
    )
    _sec(
        doc,
        "5",
        "Change Management",
        "Any scope, fee, or schedule change requires a mutually signed Change Order "
        "referencing this SOW and {{parent_agreement_ref}}. All other terms of the parent "
        "agreement remain in full force and effect.",
    )
    _add_signatures(doc, "{{provider_legal_name}}", "{{client_legal_name}}")
    path = OUT_DIR / "05_statement_of_work_sample.docx"
    doc.save(path)
    return path


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    paths = [
        build_nda(),
        build_msa(),
        build_software_dev(),
        build_saas(),
        build_sow(),
    ]
    for p in paths:
        print(f"Generated {p} ({p.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
