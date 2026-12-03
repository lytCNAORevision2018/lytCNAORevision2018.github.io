---
permalink: /awards/
title: "荣誉与奖项"
description: "学习、科研、竞赛与社会实践相关荣誉。"
author_profile: true
redirect_from:
  - /honors-awards/
---
{% assign published_awards = site.data.site_content.awards | where: "published", true %}
{% include content/page-intro.html key="awards" %}
{% if published_awards.size > 0 %}
  <div class="profile-section" id="section-awards">
    {% include content/award-entries.html items=published_awards %}
  </div>
{% endif %}
