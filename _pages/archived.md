---
layout: archive
title: "已归档"
permalink: /archived/
description: "已归档的项目、实践、分享、笔记与其他记录。"
author_profile: true
---
{% assign archive_keys = 'projects,experiences,talks,notes,outsideResearch' | split: ',' %}
{% assign archive_labels = '项目与科研,实习与实践,分享与讲座,笔记与习题,科研学习以外' | split: ',' %}
{% assign archive_total = 0 %}
{% for archive_key in archive_keys %}
  {% assign archived_items = site.data.site_content[archive_key] | where: 'published', true | where: 'archived', true %}
  {% assign archive_total = archive_total | plus: archived_items.size %}
  {% if archived_items.size > 0 %}
    <section class="archived-section" aria-labelledby="archive-{{ archive_key }}">
      <h2 id="archive-{{ archive_key }}">{{ archive_labels[forloop.index0] | escape }}</h2>
      {% include content/blog-feed.html id=archive_key items=archived_items archived=true %}
    </section>
  {% endif %}
{% endfor %}
{% if archive_total == 0 %}<p>暂无公开的归档内容。</p>{% endif %}
