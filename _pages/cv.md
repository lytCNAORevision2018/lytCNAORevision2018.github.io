---
title: "个人简历"
permalink: /cv/
description: "教育、项目、实践与荣誉经历。"
author_profile: true
redirect_from:
  - /resume/
---
{% assign data = site.data.site_content %}
{% assign cv = data.website.cv %}
{% assign cv_sections = cv.sections %}
{% if cv.visible == false %}
<p class="cv-unavailable">网页简历暂未展示。</p>
{% else %}
{% include content/page-intro.html key="cv" %}
<div class="cv-actions">
  <button class="btn" type="button" data-print-cv hidden>打印网页简历 / 另存为 PDF</button>
</div>
<script src="{{ '/assets/js/cv.js' | relative_url }}" defer></script>

<div class="cv-summary">
  {% if cv_sections.summary != false %}
  <p class="cv-summary__name">{{ data.profile.name | escape }}{% if data.profile.nameEn %} / {{ data.profile.nameEn | escape }}{% endif %}</p>
  <p>{{ data.profile.headline | escape }}</p>
  <p>{{ data.profile.summary | escape }}</p>
  {% endif %}
  {% assign job_intention = data.profile.jobIntention | strip %}
  {% if cv_sections.jobIntention != false and job_intention != blank %}<p class="cv-job-intention"><strong>求职意向</strong><br>{{ job_intention | escape | newline_to_br }}</p>{% endif %}
  {% if cv_sections.contact != false and data.profile.email != blank %}
  <div class="cv-summary__contact"><a href="mailto:{{ data.profile.email | escape }}">{{ data.profile.email | escape }}</a></div>
  {% endif %}
</div>

{% assign cv_projects = data.projects | where_exp: "item", "item.archived != true" %}
{% assign cv_experiences = data.experiences | where_exp: "item", "item.archived != true" %}
{% assign cv_talks = data.talks | where_exp: "item", "item.archived != true" %}
{% if cv_sections.education != false %}{% include content/section.html id="cv-education" title="教育经历" items=data.education %}{% endif %}
{% if cv_sections.projects != false %}{% include content/section.html id="cv-projects" title="项目与科研" items=cv_projects %}{% endif %}
{% if cv_sections.experiences != false %}{% include content/section.html id="cv-experiences" title="实习与实践" items=cv_experiences %}{% endif %}
{% if cv_sections.awards != false %}{% include content/section.html id="cv-awards" title="荣誉与奖项" items=data.awards %}{% endif %}
{% if cv_sections.skills != false %}{% include content/section.html id="cv-skills" title="技能" items=data.skills %}{% endif %}
{% if cv_sections.talks != false %}{% include content/section.html id="cv-talks" title="分享与讲座" items=cv_talks %}{% endif %}

{% if cv_sections.notes != false %}
{% assign cv_notes = data.notes | where: "showInCv", true | where_exp: "item", "item.archived != true" %}
{% assign notes_url = '/notes/' | relative_url %}
{% include content/section.html id="cv-notes" title="精选笔记与习题" items=cv_notes href=notes_url %}
{% endif %}

{% assign cv_document = data.cvDocuments | where: "published", true | first %}
{% if cv_sections.documents != false and cv_document %}
<section class="profile-section cv-document" aria-labelledby="section-cv-document">
  <div class="profile-section__heading"><h2 id="section-cv-document">PDF 简历</h2></div>
  <div class="content-list">{% include content/entry.html item=cv_document section_key="cv-documents" show_document=true %}</div>
</section>
{% endif %}

{% assign cv_materials = data.cvMaterials | where: "published", true %}
{% if cv_sections.materials != false and cv_materials.size > 0 %}
<section class="profile-section cv-materials" aria-labelledby="section-cv-materials">
  <div class="profile-section__heading"><h2 id="section-cv-materials">支撑材料</h2></div>
  {% assign material_groups = cv_materials | group_by: "category" %}
  {% for group in material_groups %}
    {% if group.name != blank %}<h3 class="cv-materials__category">{{ group.name | escape }}</h3>{% endif %}
    <div class="content-list">{% for item in group.items %}{% include content/entry.html item=item section_key="cv-materials" show_document=true %}{% endfor %}</div>
  {% endfor %}
</section>
{% endif %}
{% endif %}
