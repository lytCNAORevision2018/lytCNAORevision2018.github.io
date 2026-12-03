---
permalink: /notes/
title: "笔记与习题"
description: "课程笔记、习题整理与学习资料。"
author_profile: true
redirect_from:
  - /notes-exercises/
---
{% assign data = site.data.site_content %}
{% include content/page-intro.html key="notes" %}
{% include content/blog-feed.html id="notes" items=data.notes empty_message="暂无公开笔记或习题。" %}
